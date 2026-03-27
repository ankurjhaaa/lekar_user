import { Nunito_800ExtraBold, useFonts } from '@expo-google-fonts/nunito';
import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';

import { useColorScheme } from '@/hooks/use-color-scheme';

SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({
  duration: 0,
  fade: false,
});

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const [fontsLoaded] = useFonts({ Nunito_800ExtraBold });
  const [appReady, setAppReady] = useState(false);

  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {});

    Animated.timing(progress, {
      toValue: 1,
      duration: 3000,
      easing: Easing.inOut(Easing.ease),
      useNativeDriver: false, // color animation ke liye
    }).start();

    const timer = setTimeout(() => setAppReady(true), 3200);

    return () => clearTimeout(timer);
  }, [progress]);

  const theme = useMemo(
    () => (colorScheme === 'dark' ? DarkTheme : DefaultTheme),
    [colorScheme]
  );

  // 🎨 ONLY background animation
  const bgColor = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ['#8B0000', '#FFFFFF'],
  });

  // 🔤 instant color switch (optional smooth bhi kar sakte)
  const textColor = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ['#FFFFFF', '#8B0000'],
  });

  if (!appReady) {
    return (
      <Animated.View style={[styles.container, { backgroundColor: bgColor }]}>
        <Animated.Text
          style={[
            styles.text,
            { color: textColor, fontFamily: fontsLoaded ? 'Nunito_800ExtraBold' : undefined },
          ]}>
          lekar
        </Animated.Text>
      </Animated.View>
    );
  }

  return (
    <ThemeProvider value={theme}>
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      </Stack>
      <StatusBar style="light" />
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    fontSize: 44,
    letterSpacing: 2,
    fontFamily: 'Nunito_800ExtraBold',
    textTransform: 'lowercase',
  },
});