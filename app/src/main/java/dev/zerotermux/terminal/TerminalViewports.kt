package dev.zerotermux.terminal

/**
 * A pty has only one window size. Pick a size and apply it under the same lock:
 * a delayed browser report must not overwrite a returning phone's measurement.
 */
internal class TerminalViewports(
    initial: TerminalSize? = null,
    private val applySize: (TerminalSize) -> Unit,
) {
    private val surfaces = mutableSetOf<Any>()
    private val browsers = mutableSetOf<SessionObserver>()
    private var local = initial
    private var applied: TerminalSize? = null

    @Synchronized
    fun measured(size: TerminalSize) {
        local = size
        update()
    }

    /** Visible surfaces can overlap during navigation, rotation or split screen. */
    @Synchronized
    fun showLocal(): AutoCloseable {
        val surface = Any()
        surfaces.add(surface)
        update()
        return AutoCloseable {
            synchronized(this) {
                if (surfaces.remove(surface)) update()
            }
        }
    }

    /** Count a connected tab even before its first valid size arrives. */
    @Synchronized
    fun attach(observer: SessionObserver) {
        if (observer.endReason.value != null || !browsers.add(observer)) return
        // The socket reader can report a grid while the initial snapshot is replaying.
        if (observer.reportedSize.value != null) update()
    }

    @Synchronized
    fun reported(observer: SessionObserver) {
        if (observer in browsers && observer.endReason.value == null) update()
    }

    @Synchronized
    fun release(observer: SessionObserver) {
        if (browsers.remove(observer)) update()
    }

    private fun update() {
        val size = when {
            surfaces.isNotEmpty() || browsers.isEmpty() -> local
            browsers.size == 1 -> browsers.first().reportedSize.value ?: local
            else -> null // Freeze the last applied size until only one browser remains.
        } ?: return
        if (size == applied) return
        applySize(size)
        applied = size
    }
}
