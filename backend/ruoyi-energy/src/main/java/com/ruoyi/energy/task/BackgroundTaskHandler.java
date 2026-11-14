package com.ruoyi.energy.task;
/** Work performed serially under the same database lease as imports. */
public interface BackgroundTaskHandler
{
    void recoverInterrupted();
    boolean processOne();
}
