package com.ruoyi.energy.migration;

import static org.junit.jupiter.api.Assertions.*;
import java.nio.file.*;
import java.sql.*;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class LegacyTelemetryMigratorTest
{
    @TempDir Path directory;

    @Test void shanghaiSourceTimesBecomeUtcWithoutChangingIntervalLength()
    {
        assertEquals(Instant.parse("2024-03-15T16:00:00Z"),LegacySourceReader.utc("2024-03-16 00:00:00").toInstant(java.time.ZoneOffset.UTC));
        assertEquals(Instant.parse("2024-03-15T17:00:00Z"),LegacySourceReader.utc("2024-03-16 01:00:00").toInstant(java.time.ZoneOffset.UTC));
    }

    @Test void sourceConnectionCannotDeleteOrChangeTheOriginalDatabase() throws Exception
    {
        Path source=directory.resolve("original.sqlite");
        try(Connection c=DriverManager.getConnection("jdbc:sqlite:"+source))
        {c.createStatement().execute("CREATE TABLE sample(value INTEGER)");c.createStatement().execute("INSERT INTO sample VALUES(7)");}
        byte[] before=Files.readAllBytes(source);
        try(Connection c=LegacySourceReader.openReadOnly(source))
        {
            assertThrows(SQLException.class,()->c.createStatement().execute("DELETE FROM sample"));
            try(ResultSet rs=c.createStatement().executeQuery("SELECT value FROM sample")){assertTrue(rs.next());assertEquals(7,rs.getInt(1));}
        }
        assertArrayEquals(before,Files.readAllBytes(source));
    }

    @Test void aMissingSourceIsNotSilentlyCreatedAsAnEmptyDatabase() throws Exception
    {
        Path missing=directory.resolve("missing.sqlite");
        assertThrows(java.io.IOException.class,()->LegacySourceReader.openReadOnly(missing));
        assertFalse(Files.exists(missing));
    }
}
