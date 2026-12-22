package cn.iocoder.yudao.module.pixdol.usage;

import java.util.HashSet;

/** Pure V2 interval calculation, shared by the report and the equipment review. */
public final class UsageKernel {
  private UsageKernel() {}

  /**
   * Each device is (boundAt, revokedAt or Long.MAX_VALUE, dailyCapacityMs).
   * Sessions are (deviceIndex, startedAt, endedAt or snapshotTime).
   * For each day return (available, capacityMs, distinctUsed, usedMs), then for
   * each device (usedMs, sessionDays). All time intervals are in milliseconds.
   */
  public static long[] aggregate(long[] days, long[] devices, long[] sessions) {
    int count = devices.length / 3;
    int totals = days.length * 4;
    long[] result = new long[totals + count * 2];
    for (int day = 0; day < days.length; day++) {
      long start = days[day];
      long end = start + 86_400_000L;
      int offset = day * 4;
      for (int d = 0; d < count; d++) {
        int index = d * 3;
        if (devices[index] >= end || devices[index + 1] <= start) continue;
        result[offset]++;
        result[offset + 1] += devices[index + 2];
      }
      var active = new HashSet<Long>();
      for (int i = 0; i + 2 < sessions.length; i += 3) {
        long device = sessions[i];
        if (device < 0 || device >= count) continue;
        long from = Math.max(start, sessions[i + 1]);
        long until = Math.min(end, sessions[i + 2]);
        // A start and end exactly at midnight count once on that new day.
        if (until < from || from >= end || until == start && sessions[i + 1] < start) continue;
        long used = until - from;
        active.add(device);
        result[offset + 3] += used;
        int deviceOffset = totals + (int) device * 2;
        result[deviceOffset] += used;
        result[deviceOffset + 1]++;
      }
      result[offset + 2] = active.size();
    }
    return result;
  }
}
