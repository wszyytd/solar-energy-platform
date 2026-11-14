package com.ruoyi.energy;

import static org.junit.jupiter.api.Assertions.assertEquals;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.ConfigurableApplicationContext;

/** Protects the local configuration override across Spring profile precedence. */
class LocalConfigurationTest
{
    @TempDir Path directory;

    @Test
    void privateConfigurationOverridesDruidProfileDefaults() throws Exception
    {
        Path local = directory.resolve("backend.properties");
        Files.writeString(local, "spring.datasource.druid.master.username=fixture-user\n"
            + "spring.datasource.druid.master.password=fixture-local-secret\n"
            + "token.secret=fixture-random-token-key\n");
        for (String name : new String[]{"application.yml", "application-druid.yml"})
        {
            try (InputStream input = getClass().getResourceAsStream("/" + name))
            {
                String text = new String(input.readAllBytes(), StandardCharsets.UTF_8)
                    .replace("optional:file:./.local/backend.properties", "optional:" + local.toUri());
                Files.writeString(directory.resolve(name), text, StandardCharsets.UTF_8);
            }
        }
        SpringApplication application = new SpringApplication(OnlyConfiguration.class);
        application.setWebApplicationType(WebApplicationType.NONE);
        application.setLogStartupInfo(false);
        try (ConfigurableApplicationContext context = application.run("--spring.config.location=" + directory.toUri(), "--spring.main.banner-mode=off"))
        {
            assertEquals("fixture-user", context.getEnvironment().getProperty("spring.datasource.druid.master.username"));
            assertEquals("fixture-local-secret", context.getEnvironment().getProperty("spring.datasource.druid.master.password"));
            assertEquals("fixture-random-token-key", context.getEnvironment().getProperty("token.secret"));
        }
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class OnlyConfiguration { }
}
