package cn.iocoder.yudao.module.pixdol;

import cn.iocoder.yudao.module.pixdol.usage.UsageKernel;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Locale;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import rustanything.UsageRsNative;

/** One native call per report. Short windows can cost less on the JVM than crossing JNI. */
final class UsageEngine {
  private static final Logger LOG = LoggerFactory.getLogger(UsageEngine.class);
  private static final int NATIVE_WINDOW_DAYS = 45;
  private static final String LIBRARY_PATH = "rust-anything.lib.usage_rs";
  private static final String MODE =
      System.getProperty(
              "pixdol.usage.engine", System.getenv().getOrDefault("PIXDOL_USAGE_ENGINE", "auto"))
          .toLowerCase(Locale.ROOT);
  private static volatile boolean unavailable;

  private UsageEngine() {}

  private static final class Native {
    static final boolean loaded = load();

    private static boolean load() {
      try {
        if (System.getProperty(LIBRARY_PATH) == null) {
          String fileName = System.mapLibraryName("usage_rs");
          try (var input = UsageEngine.class.getResourceAsStream("/native/" + fileName)) {
            if (input == null) {
              LOG.info("Using Java for device statistics: {} not packaged", fileName);
              return false;
            }
            Path folder = Files.createTempDirectory("pixdol-usage-");
            folder.toFile().deleteOnExit();
            Path file = folder.resolve(fileName);
            Files.copy(input, file);
            file.toFile().deleteOnExit();
            System.setProperty(LIBRARY_PATH, file.toAbsolutePath().toString());
          }
        }
        // Resolve the entry point before advertising a working library.
        UsageRsNative.call_aggregate(new long[0], new long[0], new long[0]);
        LOG.info("PixDol device statistics JNI ready, mode={}", MODE);
        return true;
      } catch (IOException | LinkageError | RuntimeException e) {
        LOG.warn("Using Java for device statistics: {}", e.toString());
        return false;
      }
    }
  }

  static long[] aggregate(long[] days, long[] devices, long[] orders) {
    boolean compare = MODE.equals("shadow");
    boolean useNative =
        compare
            || MODE.equals("rust")
            || (MODE.equals("auto") && days.length >= NATIVE_WINDOW_DAYS && orders.length != 0);
    if (useNative && !unavailable && Native.loaded) {
      try {
        long[] result = UsageRsNative.call_aggregate(days, devices, orders);
        if (result.length != days.length * 4 + devices.length / 3 * 2) {
          throw new IllegalStateException("Unexpected statistics length");
        }
        if (!compare) return result;
        long[] reference = UsageKernel.aggregate(days, devices, orders);
        if (!Arrays.equals(result, reference)) {
          unavailable = true;
          LOG.error("Device statistics mismatch. Using Java for subsequent requests.");
        }
        return reference;
      } catch (LinkageError | RuntimeException e) {
        unavailable = true;
        LOG.warn("Native device statistics unavailable. Using Java: {}", e.toString());
      }
    }
    return UsageKernel.aggregate(days, devices, orders);
  }
}
