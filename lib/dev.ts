/** Dev/test builds only: never set in the shipped release (see scripts/build-android.sh). */
export const DEV_BUILD = (typeof __DEV__ !== 'undefined' && __DEV__) || process.env.EXPO_PUBLIC_DEV_LINKS === '1'
