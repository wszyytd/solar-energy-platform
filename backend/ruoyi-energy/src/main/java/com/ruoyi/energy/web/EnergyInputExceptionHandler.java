package com.ruoyi.energy.web;

import com.ruoyi.common.core.domain.AjaxResult;
import jakarta.validation.ConstraintViolationException;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.validation.BindException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.bind.annotation.*;

/** Keep energy input errors explicit without changing upstream controllers. */
@Order(Ordered.HIGHEST_PRECEDENCE)
@RestControllerAdvice(basePackages="com.ruoyi.energy")
public class EnergyInputExceptionHandler
{
    @ExceptionHandler({BindException.class,ConstraintViolationException.class,MethodArgumentTypeMismatchException.class,HttpMessageNotReadableException.class})
    public AjaxResult invalidInput(Exception error) {return AjaxResult.error(400,"请求参数不合法");}
}
