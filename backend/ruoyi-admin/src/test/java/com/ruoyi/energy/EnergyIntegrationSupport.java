package com.ruoyi.energy;

import static org.junit.jupiter.api.Assertions.*;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;
import com.fasterxml.jackson.databind.JsonNode;
import com.ruoyi.RuoYiApplication;
import com.ruoyi.common.constant.CacheConstants;
import com.ruoyi.common.core.redis.RedisCache;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.*;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(classes = RuoYiApplication.class, webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
abstract class EnergyIntegrationSupport
{
    @Autowired protected TestRestTemplate http;
    @Autowired protected DataSource dataSource;
    @Autowired protected RedisCache redis;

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

    protected HttpHeaders login(String username, String password)
    {
        JsonNode captcha = http.getForObject("/captchaImage", JsonNode.class);
        assertEquals(200, captcha.path("code").asInt());
        Object answer = redis.getCacheObject(CacheConstants.CAPTCHA_CODE_KEY + captcha.path("uuid").asText());
        assertNotNull(answer);
        JsonNode response = http.postForObject("/login", Map.of("username",username,"password",password,"uuid",captcha.path("uuid").asText(),"code",answer.toString()),JsonNode.class);
        assertEquals(200,response.path("code").asInt(),"Fixture login failed");
        HttpHeaders headers=new HttpHeaders();headers.setBearerAuth(response.path("token").asText());
        return headers;
    }

    protected JsonNode get(String path, HttpHeaders headers)
    {
        return http.exchange(path,HttpMethod.GET,new HttpEntity<>(headers),JsonNode.class).getBody();
    }

    protected void logout(HttpHeaders headers)
    {
        http.exchange("/logout",HttpMethod.POST,new HttpEntity<>(headers),JsonNode.class);
    }
}
