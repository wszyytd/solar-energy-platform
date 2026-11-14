package com.ruoyi.energy.health;
import java.util.Map;
import com.ruoyi.common.annotation.Anonymous;
import com.ruoyi.common.core.domain.AjaxResult;
import com.ruoyi.energy.task.TaskDiagnosticsService;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
@RestController
@RequestMapping("/api/v1/energy")
public class EnergyHealthController
{
    private final EnergyReadinessService readiness;
    private final TaskDiagnosticsService diagnostics;
    public EnergyHealthController(EnergyReadinessService readiness,TaskDiagnosticsService diagnostics){this.readiness=readiness;this.diagnostics=diagnostics;}
    @Anonymous @GetMapping("/health/live")
    public AjaxResult live(){return AjaxResult.success(Map.of("status","UP"));}
    @Anonymous @GetMapping("/health/ready")
    public ResponseEntity<AjaxResult> ready()
    {
        Map<String,Object> result=readiness.check();boolean up=Boolean.TRUE.equals(result.get("ready"));
        return ResponseEntity.status(up?200:503).body(new AjaxResult(up?200:503,up?"就绪":"未就绪",result));
    }
    @GetMapping("/tasks/diagnostics") @PreAuthorize("@ss.hasPermi('energy:import:list')")
    public AjaxResult tasks(){return AjaxResult.success(diagnostics.snapshot());}
}
