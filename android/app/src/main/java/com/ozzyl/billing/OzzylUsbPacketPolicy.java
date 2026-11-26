package com.ozzyl.billing;

/** Pure bounded-transfer contract shared by USB Host and local JVM tests. */
public final class OzzylUsbPacketPolicy {
    public static final int MAX_PACKET = 4096;
    private OzzylUsbPacketPolicy() {}

    public static void validatePacketSize(int length) {
        if (length < 1 || length > MAX_PACKET)
            throw new IllegalArgumentException("USB ESC/POS packet must be 1–4096 bytes");
    }

    /**
     * Continue only the unsent suffix acknowledged by USB bulkTransfer.
     * An uncertain zero/negative transfer is terminal; never resend the
     * complete receipt or retry a packet automatically.
     */
    public static int advance(int offset, int total, int reported) {
        validatePacketSize(total);
        if (offset < 0 || offset >= total || reported <= 0 || reported > total - offset)
            throw new IllegalStateException("USB transfer was incomplete or uncertain");
        return offset + reported;
    }
}
