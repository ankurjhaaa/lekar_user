import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Linking, Platform, StyleSheet, ToastAndroid, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

const LEKAR_URL = 'https://app.lekar.in/login';
const ALLOWED_HOST = (() => {
  try {
    return new URL(LEKAR_URL).host;
  } catch {
    return '';
  }
})();

const GEOLOCATION_BRIDGE_SCRIPT = `
  (function () {
    if (window.__LEKAR_GEO_BRIDGE__) {
      return;
    }
    window.__LEKAR_GEO_BRIDGE__ = true;

    const currentRequests = {};
    const watchCallbacks = {};
    let nextWatchId = 1;

    const send = function (payload) {
      window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    };

    navigator.geolocation.getCurrentPosition = function (success, error, options) {
      const requestId = 'cur_' + Date.now() + '_' + Math.random().toString(36).slice(2);
      currentRequests[requestId] = { success: success, error: error };
      send({ type: 'GEO_GET_CURRENT', requestId: requestId, options: options || {} });
    };

    navigator.geolocation.watchPosition = function (success, error, options) {
      const watchId = nextWatchId++;
      watchCallbacks[watchId] = { success: success, error: error };
      send({ type: 'GEO_WATCH_START', watchId: watchId, options: options || {} });
      return watchId;
    };

    navigator.geolocation.clearWatch = function (watchId) {
      delete watchCallbacks[watchId];
      send({ type: 'GEO_WATCH_STOP', watchId: watchId });
    };

    const onNativeMessage = function (event) {
      let data;
      try {
        data = JSON.parse(event.data);
      } catch (e) {
        return;
      }

      if (!data || !data.type) {
        return;
      }

      if (data.type === 'GEO_CURRENT_SUCCESS' && currentRequests[data.requestId]) {
        const req = currentRequests[data.requestId];
        delete currentRequests[data.requestId];
        req.success && req.success(data.position);
      }

      if (data.type === 'GEO_CURRENT_ERROR' && currentRequests[data.requestId]) {
        const req = currentRequests[data.requestId];
        delete currentRequests[data.requestId];
        req.error && req.error(data.error);
      }

      if (data.type === 'GEO_WATCH_SUCCESS' && watchCallbacks[data.watchId]) {
        const req = watchCallbacks[data.watchId];
        req.success && req.success(data.position);
      }

      if (data.type === 'GEO_WATCH_ERROR' && watchCallbacks[data.watchId]) {
        const req = watchCallbacks[data.watchId];
        req.error && req.error(data.error);
      }
    };

    window.addEventListener('message', onNativeMessage);
    document.addEventListener('message', onNativeMessage);
  })();
  true;
`;

export default function HomeScreen() {
  const webViewRef = useRef<WebView>(null);
  const watchSubscriptionsRef = useRef(new Map<number, Location.LocationSubscription>());
  const [canGoBack, setCanGoBack] = useState(false);
  const lastBackPressRef = useRef(0);

  const postToWebView = useCallback((payload: object) => {
    const encoded = JSON.stringify(payload).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    webViewRef.current?.injectJavaScript(
      `window.dispatchEvent(new MessageEvent('message', { data: '${encoded}' })); true;`
    );
  }, []);

  const ensureLocationPermission = useCallback(async () => {
    const current = await Location.getForegroundPermissionsAsync();
    if (current.granted) {
      return true;
    }

    const requested = await Location.requestForegroundPermissionsAsync();
    return requested.granted;
  }, []);

  const buildPosition = useCallback((loc: Location.LocationObject) => {
    const timestamp = loc.timestamp ?? Date.now();
    return {
      coords: {
        latitude: loc.coords.latitude,
        longitude: loc.coords.longitude,
        accuracy: loc.coords.accuracy ?? null,
        altitude: loc.coords.altitude ?? null,
        altitudeAccuracy: loc.coords.altitudeAccuracy ?? null,
        heading: loc.coords.heading ?? null,
        speed: loc.coords.speed ?? null,
      },
      timestamp,
    };
  }, []);

  const locationError = useCallback((message: string) => {
    return {
      code: 1,
      message,
    };
  }, []);

  const handleWebMessage = useCallback(
    async (event: any) => {
      let data: any;
      try {
        data = JSON.parse(event.nativeEvent?.data ?? '{}');
      } catch {
        return;
      }

      if (!data?.type) {
        return;
      }

      if (data.type === 'GEO_GET_CURRENT') {
        const granted = await ensureLocationPermission();
        if (!granted) {
          postToWebView({
            type: 'GEO_CURRENT_ERROR',
            requestId: data.requestId,
            error: locationError('Location permission denied'),
          });
          return;
        }

        try {
          const loc = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.High,
          });
          postToWebView({
            type: 'GEO_CURRENT_SUCCESS',
            requestId: data.requestId,
            position: buildPosition(loc),
          });
        } catch {
          postToWebView({
            type: 'GEO_CURRENT_ERROR',
            requestId: data.requestId,
            error: locationError('Unable to fetch current location'),
          });
        }
        return;
      }

      if (data.type === 'GEO_WATCH_START') {
        const watchId = Number(data.watchId);
        if (!watchId) {
          return;
        }

        const granted = await ensureLocationPermission();
        if (!granted) {
          postToWebView({
            type: 'GEO_WATCH_ERROR',
            watchId,
            error: locationError('Location permission denied'),
          });
          return;
        }

        try {
          const subscription = await Location.watchPositionAsync(
            {
              accuracy: Location.Accuracy.High,
              timeInterval: 1000,
              distanceInterval: 1,
            },
            (loc) => {
              postToWebView({
                type: 'GEO_WATCH_SUCCESS',
                watchId,
                position: buildPosition(loc),
              });
            }
          );
          watchSubscriptionsRef.current.set(watchId, subscription);
        } catch {
          postToWebView({
            type: 'GEO_WATCH_ERROR',
            watchId,
            error: locationError('Unable to start live location'),
          });
        }
        return;
      }

      if (data.type === 'GEO_WATCH_STOP') {
        const watchId = Number(data.watchId);
        const subscription = watchSubscriptionsRef.current.get(watchId);
        subscription?.remove();
        watchSubscriptionsRef.current.delete(watchId);
      }
    },
    [buildPosition, ensureLocationPermission, locationError, postToWebView]
  );

  useEffect(() => {
    return () => {
      watchSubscriptionsRef.current.forEach((subscription) => subscription.remove());
      watchSubscriptionsRef.current.clear();
    };
  }, []);

  const handleBackPress = useCallback(() => {
    if (canGoBack) {
      webViewRef.current?.goBack();
      return true;
    }

    const now = Date.now();
    const isDoublePress = now - lastBackPressRef.current < 2000;

    if (isDoublePress) {
      BackHandler.exitApp();
      return true;
    }

    lastBackPressRef.current = now;
    if (Platform.OS === 'android') {
      ToastAndroid.show('Press back again to exit', ToastAndroid.SHORT);
    }
    return true;
  }, [canGoBack]);

  const handleShouldStartLoad = useCallback((request: any) => {
    const url = request?.url ?? '';
    if (!url) {
      return false;
    }

    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      Linking.openURL(url).catch(() => {});
      return false;
    }

    try {
      const host = new URL(url).host;
      if (host === ALLOWED_HOST) {
        return true;
      }
    } catch {
      // Fall through to open externally.
    }

    Linking.openURL(url).catch(() => {});
    return false;
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', handleBackPress);
    return () => subscription.remove();
  }, [handleBackPress]);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.webContainer}>
        <WebView
          ref={webViewRef}
          source={{ uri: LEKAR_URL }}
          geolocationEnabled
          javaScriptEnabled
          domStorageEnabled
          startInLoadingState={true}
          mixedContentMode="always"
          allowUniversalAccessFromFileURLs
          originWhitelist={['*']}
          setSupportMultipleWindows={false}
          injectedJavaScriptBeforeContentLoaded={GEOLOCATION_BRIDGE_SCRIPT}
          onMessage={handleWebMessage}
          onNavigationStateChange={(navState) => setCanGoBack(navState.canGoBack)}
          onShouldStartLoadWithRequest={handleShouldStartLoad}
          allowsBackForwardNavigationGestures
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  webContainer: {
    flex: 1,
  },
});
