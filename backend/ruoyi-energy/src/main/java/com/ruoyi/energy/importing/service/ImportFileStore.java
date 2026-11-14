package com.ruoyi.energy.importing.service;

import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.util.*;
import java.util.zip.*;
import com.fasterxml.jackson.core.*;
import com.ruoyi.common.exception.ServiceException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MultipartFile;

@Component
public class ImportFileStore
{
    public static final long MAX_BYTES=20L*1024*1024;
    private final Path root;
    public ImportFileStore(@Value("${energy.import.archive:./runtime/archive/imports}") String directory) {root=Path.of(directory).toAbsolutePath().normalize();}
    public record StoredFile(String relativePath,String originalName,String hash,long bytes) {}

    public StoredFile save(MultipartFile file,String extension)
    {
        String name=Objects.toString(file.getOriginalFilename(),"upload").replace('\\','/');name=name.substring(name.lastIndexOf('/')+1);
        if(name.isBlank() || name.length()>255 || !name.toLowerCase(Locale.ROOT).endsWith("."+extension))throw new ServiceException("文件扩展名不匹配",400);
        if(file.isEmpty() || file.getSize()>MAX_BYTES)throw new ServiceException("文件须非空且不超过20 MiB",400);
        Path saved=root.resolve(UUID.randomUUID()+".bin");
        try
        {
            Files.createDirectories(root);
            MessageDigest digest=MessageDigest.getInstance("SHA-256");long count=0;
            try(InputStream input=file.getInputStream();OutputStream output=Files.newOutputStream(saved,StandardOpenOption.CREATE_NEW))
            {
                byte[] block=new byte[8192];int read;
                while((read=input.read(block))!=-1)
                {
                    count+=read;if(count>MAX_BYTES)throw new ServiceException("文件超过20 MiB",400);
                    output.write(block,0,read);digest.update(block,0,read);
                }
            }
            if(count==0)throw new ServiceException("文件内容为空",400);
            validateContent(saved,extension);
            return new StoredFile(saved.getFileName().toString(),name,HexFormat.of().formatHex(digest.digest()),count);
        }
        catch(Exception error)
        {
            try{Files.deleteIfExists(saved);}catch(IOException ignored){}
            if(error instanceof ServiceException known)throw known;
            throw new ServiceException("文件内容不合法或无法归档",400);
        }
    }

    private static void validateContent(Path file,String extension) throws IOException
    {
        if(extension.equals("json"))
        {
            JsonFactory factory=JsonFactory.builder().streamReadConstraints(StreamReadConstraints.builder().maxNestingDepth(64).maxStringLength(65536).maxNumberLength(128).build()).build();
            try(JsonParser parser=factory.createParser(file.toFile()))
            {
                JsonToken first=parser.nextToken();
                if(first!=JsonToken.START_ARRAY && first!=JsonToken.START_OBJECT)throw new IOException("JSON root required");
                parser.skipChildren();if(parser.nextToken()!=null)throw new IOException("Multiple JSON roots");
            }
        }
        else if(extension.equals("xlsx"))
        {
            boolean types=false,workbook=false;long expanded=0;int entries=0;
            try(ZipInputStream zip=new ZipInputStream(Files.newInputStream(file)))
            {
                ZipEntry entry;byte[] buffer=new byte[8192];
                while((entry=zip.getNextEntry())!=null)
                {
                    if(++entries>2048)throw new IOException("Too many ZIP entries");
                    types|=entry.getName().equals("[Content_Types].xml");workbook|=entry.getName().equals("xl/workbook.xml");
                    int n;while((n=zip.read(buffer))!=-1)if((expanded+=n)>128L*1024*1024)throw new IOException("Expanded workbook too large");
                }
            }
            if(!types || !workbook)throw new IOException("XLSX package required");
        }
        else throw new IOException("Unsupported file type");
    }

    public InputStream open(String relative,String expectedHash) throws IOException
    {
        Path file=resolve(relative);
        try(InputStream input=Files.newInputStream(file))
        {
            MessageDigest digest=MessageDigest.getInstance("SHA-256");byte[] b=new byte[8192];int n;
            while((n=input.read(b))!=-1)digest.update(b,0,n);
            if(!HexFormat.of().formatHex(digest.digest()).equals(expectedHash))throw new IOException("Archived file checksum mismatch");
        }
        catch(NoSuchAlgorithmException impossible){throw new IllegalStateException(impossible);}
        return Files.newInputStream(file);
    }
    public void discard(StoredFile file)
    {
        try{Files.deleteIfExists(resolve(file.relativePath()));}catch(IOException error){throw new IllegalStateException("Cannot remove unreferenced upload",error);}
    }
    private Path resolve(String relative)
    {
        Path file=root.resolve(relative).normalize();
        if(!file.getParent().equals(root) || Files.isSymbolicLink(file))throw new IllegalArgumentException("Invalid archive reference");
        return file;
    }
}
