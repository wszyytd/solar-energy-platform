package com.ruoyi.energy;

import static org.junit.jupiter.api.Assertions.*;

import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;
import com.fasterxml.jackson.databind.JsonNode;
import com.ruoyi.RuoYiApplication;
import com.ruoyi.common.constant.CacheConstants;
import com.ruoyi.common.core.redis.RedisCache;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/** Real MySQL + isolated Redis + embedded HTTP; no Docker or disabled captcha. */
@SpringBootTest(classes = RuoYiApplication.class, webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class BackendBaselineIT
{
    @Autowired private TestRestTemplate http;
    @Autowired private DataSource dataSource;
    @Autowired private RedisCache redis;

    @DynamicPropertySource
    static void isolatedDependencies(DynamicPropertyRegistry properties)
    {
        String url = required("ENERGY_IT_DB_URL");
        if (!url.matches("jdbc:mysql://(localhost|127\\.0\\.0\\.1):[0-9]+/ry_energy_[a-zA-Z0-9_]*test(\\?.*)?"))
            throw new IllegalStateException("ENERGY_IT_DB_URL must name a local ry_energy_*test schema");
        properties.add("spring.datasource.druid.master.url", () -> url);
        properties.add("spring.datasource.druid.master.username", () -> required("ENERGY_IT_DB_USERNAME"));
        properties.add("spring.datasource.druid.master.password", () -> required("ENERGY_IT_DB_PASSWORD"));
        properties.add("spring.data.redis.host", () -> "127.0.0.1");
        properties.add("spring.data.redis.port", () -> Integer.parseInt(System.getenv().getOrDefault("ENERGY_IT_REDIS_PORT", "6380")));
        properties.add("spring.data.redis.database", () -> 15);
        properties.add("spring.data.redis.password", () -> System.getenv().getOrDefault("ENERGY_IT_REDIS_PASSWORD", ""));
        properties.add("token.secret", () -> UUID.randomUUID().toString() + UUID.randomUUID());
        properties.add("spring.quartz.auto-startup", () -> false);
        properties.add("energy.tasks.enabled", () -> false);
        properties.add("spring.datasource.druid.statViewServlet.enabled", () -> false);
        properties.add("logging.level.com.ruoyi", () -> "WARN");
    }

    private static String required(String key)
    {
        String value = System.getenv(key);
        if (value == null || value.isBlank()) throw new IllegalStateException("Missing test environment variable: " + key);
        return value;
    }

    @Test
    void databaseAndCacheAreRealAndIsolated()
    {
        String schema = new JdbcTemplate(dataSource).queryForObject("SELECT DATABASE()", String.class);
        assertTrue(schema != null && schema.startsWith("ry_energy_") && schema.endsWith("test"));
        String key = "energy:it:" + UUID.randomUUID();
        try
        {
            redis.setCacheObject(key, "round-trip");
            assertEquals("round-trip", redis.getCacheObject(key));
        }
        finally { redis.deleteObject(key); }
    }

    @Test
    void unauthenticatedRequestsAreRejected()
    {
        assertEquals(401, http.getForObject("/getInfo", JsonNode.class).path("code").asInt());
        assertEquals(401, http.getForObject("/system/user/list", JsonNode.class).path("code").asInt());
    }

    @Test
    void captchaCannotBeBypassed()
    {
        JsonNode result = http.postForObject("/login", Map.of("username", "admin", "password", "admin123", "code", "", "uuid", UUID.randomUUID().toString()), JsonNode.class);
        assertNotEquals(200, result.path("code").asInt());
        assertFalse(result.has("token"));
    }

    @Test
    void captchaLoginPermissionsAndLogoutWorkOverHttp()
    {
        JsonNode captcha = http.getForObject("/captchaImage", JsonNode.class);
        assertEquals(200, captcha.path("code").asInt());
        assertTrue(captcha.path("captchaEnabled").asBoolean());
        assertTrue(captcha.path("img").asText().length() > 10);
        String uuid = captcha.path("uuid").asText();
        Object answer = redis.getCacheObject(CacheConstants.CAPTCHA_CODE_KEY + uuid);
        assertNotNull(answer, "Captcha must be stored in the isolated Redis database");
        JsonNode login = http.postForObject("/login", Map.of("username", "admin", "password", "admin123", "code", answer.toString(), "uuid", uuid), JsonNode.class);
        assertEquals(200, login.path("code").asInt(), "Fixture admin should authenticate");
        assertTrue(login.path("token").asText().length() > 10, "Login must issue a token");
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(login.path("token").asText());
        HttpEntity<Void> authenticated = new HttpEntity<>(headers);
        try
        {
            JsonNode info = http.exchange("/getInfo", HttpMethod.GET, authenticated, JsonNode.class).getBody();
            assertEquals(200, info.path("code").asInt());
            assertEquals("admin", info.path("user").path("userName").asText());
            assertEquals("*:*:*", info.path("permissions").get(0).asText());
            for (String path : new String[]{"/getRouters", "/system/user/list", "/system/role/list", "/system/menu/list"})
                assertEquals(200, http.exchange(path, HttpMethod.GET, authenticated, JsonNode.class).getBody().path("code").asInt(), path);
        }
        finally
        {
            assertEquals(200, http.exchange("/logout", HttpMethod.POST, authenticated, JsonNode.class).getBody().path("code").asInt());
        }
        assertEquals(401, http.exchange("/getInfo", HttpMethod.GET, authenticated, JsonNode.class).getBody().path("code").asInt(), "Logged-out token must stop authorizing requests");
    }
}
