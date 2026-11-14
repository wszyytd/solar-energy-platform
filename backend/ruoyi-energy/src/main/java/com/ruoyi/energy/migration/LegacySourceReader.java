package com.ruoyi.energy.migration;

import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.sql.*;
import java.time.*;
import java.util.HexFormat;

/** Only the trusted operator CLI opens legacy files; there is no HTTP path input. */
public final class LegacySourceReader
{
    private LegacySourceReader() { }
    public static LocalDateTime utc(String text)
    {
        return LocalDateTime.ofInstant(LocalDateTime.parse(text.replace(' ','T')).atZone(ZoneId.of("Asia/Shanghai")).toInstant(),ZoneOffset.UTC);
    }

    public static Connection openReadOnly(Path source) throws IOException,SQLException
    {
        Path file=source.toRealPath();
        if(!Files.isRegularFile(file))throw new IOException("Legacy source is not a regular file");
        Path wal=Path.of(file+"-wal");
        if(Files.exists(wal) && Files.size(wal)>0)throw new IOException("Use a checkpointed immutable SQLite snapshot, not an active WAL database");
        Connection connection=DriverManager.getConnection("jdbc:sqlite:"+file.toUri()+"?mode=ro");
        try {connection.createStatement().execute("PRAGMA query_only=ON");return connection;}
        catch(SQLException error){connection.close();throw error;}
    }

    public static String fingerprint(Path file) throws IOException
    {
        try
        {
            MessageDigest digest=MessageDigest.getInstance("SHA-256");
            try(InputStream input=new DigestInputStream(Files.newInputStream(file),digest)) {input.transferTo(OutputStream.nullOutputStream());}
            return HexFormat.of().formatHex(digest.digest());
        }
        catch(NoSuchAlgorithmException impossible) {throw new IllegalStateException(impossible);}
    }

    public static String origin(String hash) {return "LEGACY_"+hash.substring(0,16);}
}
