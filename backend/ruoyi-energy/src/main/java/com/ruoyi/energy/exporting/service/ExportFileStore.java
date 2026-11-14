package com.ruoyi.energy.exporting.service;

import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** No client supplied paths; artifacts live outside RuoYi's public upload directory. */
@Component
public class ExportFileStore
{
    private final Path root;
    public ExportFileStore(@Value("${energy.export.directory:./runtime/exports}") String directory)
    {root=Path.of(directory).toAbsolutePath().normalize();}
    public Path file(String key,String extension) throws IOException
    {
        if(key==null || !key.matches("[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}") || !Set.of("tmp","csv").contains(extension))throw new IOException("Invalid generated file reference");
        Files.createDirectories(root);
        Path result=root.resolve(key+"."+extension);
        if(!result.getParent().equals(root) || Files.isSymbolicLink(result))throw new IOException("Invalid export path");
        return result;
    }
    public void publish(String key) throws IOException
    {Files.move(file(key,"tmp"),file(key,"csv"),StandardCopyOption.ATOMIC_MOVE);}
    public void discard(String key) throws IOException
    {if(key!=null){Files.deleteIfExists(file(key,"tmp"));Files.deleteIfExists(file(key,"csv"));}}
    public String hash(Path file) throws IOException
    {
        try(InputStream input=Files.newInputStream(file))
        {
            MessageDigest digest=MessageDigest.getInstance("SHA-256");byte[] buffer=new byte[8192];int read;
            while((read=input.read(buffer))!=-1)digest.update(buffer,0,read);
            return HexFormat.of().formatHex(digest.digest());
        }
        catch(NoSuchAlgorithmException impossible){throw new IllegalStateException(impossible);}
    }
}
