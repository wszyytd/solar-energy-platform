package com.ruoyi.energy.task;

public enum TaskState
{
    QUEUED,RUNNING,SUCCESS,PARTIAL,FAILED,INTERRUPTED;
    public boolean canTransitionTo(TaskState next)
    {
        return this==QUEUED && next==RUNNING || this==RUNNING && (next==SUCCESS || next==PARTIAL || next==FAILED || next==INTERRUPTED);
    }
    public boolean retryable() {return this==PARTIAL || this==FAILED || this==INTERRUPTED;}
}
