package com.ruoyi.energy.task;

import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;

class TaskStateTest
{
    @Test void successfulExecutionsCannotBeReclaimedOrRetried()
    {
        assertTrue(TaskState.QUEUED.canTransitionTo(TaskState.RUNNING));
        assertTrue(TaskState.RUNNING.canTransitionTo(TaskState.SUCCESS));
        assertTrue(TaskState.RUNNING.canTransitionTo(TaskState.INTERRUPTED));
        assertFalse(TaskState.SUCCESS.canTransitionTo(TaskState.RUNNING));
        assertFalse(TaskState.SUCCESS.retryable());
        assertTrue(TaskState.PARTIAL.retryable());
        assertTrue(TaskState.FAILED.retryable());
        assertTrue(TaskState.INTERRUPTED.retryable());
        assertFalse(TaskState.QUEUED.retryable());
    }
}
