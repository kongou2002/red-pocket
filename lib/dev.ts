/** Dev/test builds only: never set in the shipped release (see scripts/build-android.sh). */
export const DEV_BUILD = (typeof __DEV__ !== 'undefined' && __DEV__) || process.env.EXPO_PUBLIC_DEV_LINKS === '1'
/** Folded to one literal at bundle time; scripts/build-android.sh checks the release bundle holds rp-build:release. */
export const BUILD_MARK = process.env.EXPO_PUBLIC_DEV_LINKS === '1' ? 'rp-build:devlinks' : 'rp-build:release'
