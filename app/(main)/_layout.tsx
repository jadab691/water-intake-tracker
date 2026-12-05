import BottomNavbar from "@/components/BottomNavbar";
import {
  initializeUserData,
  type AppUserIdentity,
} from "@/utils/localDatabase";
import { useAppAuth } from "@/utils/auth";
import { Redirect, Stack } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, TouchableOpacity, View } from "react-native";
import Text from "@/components/Text";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export default function MainLayout() {
  const { isSignedIn, isLoaded, user } = useAppAuth();
  const insets = useSafeAreaInsets();
  const [localReadyKey, setLocalReadyKey] = useState<string | null>(null);
  const [localError, setLocalError] = useState<{
    key: string;
    message: string;
  } | null>(null);
  const [databaseRetry, setDatabaseRetry] = useState(0);

  const identity = useMemo<AppUserIdentity | null>(
    () =>
      isSignedIn && user?.id
        ? {
            id: user.id,
            name: user.fullName || user.firstName || "",
          }
        : null,
    [isSignedIn, user],
  );
  const identityKey = identity
    ? `${identity.id}:${databaseRetry}:${identity.name}`
    : null;

  useEffect(() => {
    if (!identity || !identityKey) return;

    let active = true;

    const initialize = async () => {
      try {
        await initializeUserData(identity);
        if (!active) return;
        setLocalReadyKey(identityKey);
        setLocalError((current) =>
          current?.key === identityKey ? null : current,
        );
      } catch (error) {
        if (!active) return;
        console.error("Could not initialize local app data:", error);
        setLocalError({
          key: identityKey,
          message:
            error instanceof Error
              ? error.message
              : "Could not initialize local app data.",
        });
      }
    };

    void initialize();
    return () => {
      active = false;
    };
  }, [identity, identityKey]);

  if (!isLoaded) {
    return (
      <View className="flex-1 bg-[#FAFAFA] justify-center items-center">
        <ActivityIndicator size="large" color="#0090C8" />
      </View>
    );
  }

  if (!isSignedIn) {
    return <Redirect href={"/login"} />;
  }

  if (localReadyKey !== identityKey || localError?.key === identityKey) {
    return (
      <View className="flex-1 bg-[#FAFAFA] justify-center items-center px-8">
        {localError?.key === identityKey ? (
          <>
            <Text className="text-center text-[#DC2626] text-base">
              {localError.message}
            </Text>
            <TouchableOpacity
              onPress={() => {
                setDatabaseRetry((value) => value + 1);
              }}
              className="mt-4 rounded-xl bg-[#0090C8] px-5 py-3"
            >
              <Text className="text-white">Retry</Text>
            </TouchableOpacity>
          </>
        ) : (
          <ActivityIndicator size="large" color="#0090C8" />
        )}
      </View>
    );
  }

  return (
    <View className="flex-1 bg-[#FAFAFA]" style={{ paddingTop: insets.top }}>
      <Stack
        screenOptions={{
          headerShown: false,
          animation: "fade",
          animationDuration: 150,
          contentStyle: { backgroundColor: "#FAFAFA" },
        }}
      />
      <BottomNavbar />
    </View>
  );
}
