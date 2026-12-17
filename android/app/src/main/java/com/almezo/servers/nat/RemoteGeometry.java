package com.almezo.servers.nat;

/** Coordinates are unscaled screen pixels. The signs are physical, independent of language. */
final class RemoteGeometry {
    private RemoteGeometry() {}

    static float score(float along, float across, float length, float breadth,
                       float density, boolean list) {
        if (along <= Math.max(3 * density, Math.min(length * 0.12f, 12 * density)))
            return Float.POSITIVE_INFINITY;
        // Within a recycler, never wrap to an unrelated row while a row is being bound.
        if (list && across >= breadth - 2 * density) return Float.POSITIVE_INFINITY;
        float gap = Math.max(0, across - breadth);
        return Math.max(0, along - length) + 0.12f * along + 0.35f * across +
                1.8f * gap + (gap > 2 * density ? 1_000_000f : 0);
    }
}
