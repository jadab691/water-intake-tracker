import Activity from "@/components/Activity";
import Btn from "@/components/Btn";
import Confetti from "@/components/Confetti";
import CustomAmountModal from "@/components/CustomAmountModal";
import Quickadd from "@/components/Quickadd";
import Text from "@/components/Text";
import WaterWaveCircle from "@/components/WaterWaveCircle";
import {
  addWaterLog,
  deleteWaterLog,
  getCups,
  getUserProfile,
  getWaterLogsForDay,
  updateWaterLog,
} from "@/utils/localDatabase";
import { useAppAuth } from "@/utils/auth";
import Entypo from "@expo/vector-icons/Entypo";
import FontAwesome from "@expo/vector-icons/FontAwesome";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  RefreshControl,
  ScrollView,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

type Cup = {
  id: number;
  name: string;
  volume: number;
  unit: string;
};

type WaterLog = {
  id: number;
  amount_ml: number;
  logged_at: string;
  notes: string;
};

type DailyStats = {
  total_ml: number;
  goal_met: boolean;
  log_count: number;
};

export const DEFAULT_CUPS: Cup[] = [
  { id: 1, name: "Glass", volume: 250, unit: "ml" },
  { id: 2, name: "Bottle", volume: 500, unit: "ml" },
];

const Home = () => {
  const { user } = useAppAuth();
  const router = useRouter();

  const [modalVisible, setModalVisible] = useState(false);
  const [editingLog, setEditingLog] = useState<WaterLog | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editNote, setEditNote] = useState("");
  const [isUpdatingLog, setIsUpdatingLog] = useState(false);
  const [showConfetti, setShowConfetti] = useState(false);
  const prevPercentageRef = useRef<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [cups, setCups] = useState<Cup[]>([]);
  const [waterLogs, setWaterLogs] = useState<WaterLog[]>([]);
  const [profileName, setProfileName] = useState("");
  const [dailyStats, setDailyStats] = useState<DailyStats>(() =>
    ({ total_ml: 0, goal_met: false, log_count: 0 }),
  );
  const [dailyGoal, setDailyGoal] = useState<number>(2000);
  // Unit fixed to ml

  const getClerkUserId = () => user?.id || "";

  const formatTime = (isoString: string): string => {
    try {
      const date = new Date(isoString);
      return date.toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      });
    } catch {
      return isoString;
    }
  };

  const formatDate = (): string => {
    const today = new Date();
    return today.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      weekday: "short",
    });
  };

  const calculateHydrationPercentage = (): number => {
    if (dailyGoal <= 0) return 0;
    return Math.min(Math.round((dailyStats.total_ml / dailyGoal) * 100), 100);
  };

  const loadHomeData = useCallback(async () => {
    const uid = user?.id || "";
    if (!uid) {
      setIsLoading(false);
      return;
    }

    try {
      const [profile, localCups, logs] = await Promise.all([
        getUserProfile(uid),
        getCups(uid),
        getWaterLogsForDay(uid),
      ]);
      const total = logs.reduce((sum, log) => sum + log.amount_ml, 0);
      setProfileName(profile.name);
      setDailyGoal(profile.dailyGoalMl);
      setCups(localCups);
      setWaterLogs(logs);
      setDailyStats({
        total_ml: total,
        goal_met: total >= profile.dailyGoalMl,
        log_count: logs.length,
      });
    } catch (error) {
      console.error("Error loading local home data:", error);
      Alert.alert(
        "Local data unavailable",
        error instanceof Error ? error.message : "Could not read local hydration data.",
      );
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
      loadHomeData();
    }, [loadHomeData]),
  );

  const logWater = async (amount: number, note: string) => {
    const clerkUserId = getClerkUserId();
    if (!clerkUserId) {
      Alert.alert("Error", "User not authenticated.");
      return;
    }

    const wasAlreadyMet = dailyStats.total_ml >= dailyGoal;
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      await addWaterLog(clerkUserId, amount, note);
      await loadHomeData();
      if (!wasAlreadyMet && dailyStats.total_ml + amount >= dailyGoal) {
        setShowConfetti(true);
      }
    } catch (error) {
      console.error("Error saving local water log:", error);
      Alert.alert(
        "Error",
        error instanceof Error ? error.message : "Failed to save water intake locally.",
      );
    }
  };

  const handleAddWaterFromCup = (cup: Cup) => {
    void logWater(cup.volume, `Added from ${cup.name}`);
  };

  const handleAddCustomWater = (amount: string, note?: string) => {
    const volume = parseInt(amount, 10);
    if (Number.isNaN(volume) || volume <= 0) {
      Alert.alert("Error", "Please enter a valid amount.");
      return;
    }
    setModalVisible(false);
    void logWater(volume, note ?? "");
  };

  const handleDeleteLog = (log: WaterLog) => {
    Alert.alert(
      "Delete Activity",
      `Are you sure you want to delete this ${log.amount_ml} ml log?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void deleteWaterLogLocally(log);
          },
        },
      ],
    );
  };

  const handleEditLog = (log: WaterLog) => {
    setEditingLog(log);
    setEditAmount(String(log.amount_ml));
    setEditNote(log.notes);
  };

  const saveEditedLog = async () => {
    const userId = getClerkUserId();
    const amount = Number(editAmount);
    if (!userId || !editingLog) return;
    if (!Number.isInteger(amount) || amount <= 0) {
      Alert.alert("Invalid amount", "Enter a positive whole number of milliliters.");
      return;
    }

    setIsUpdatingLog(true);
    try {
      await updateWaterLog(userId, editingLog.id, amount, editNote);
      setEditingLog(null);
      await loadHomeData();
    } catch (error) {
      console.error("Error updating local water log:", error);
      Alert.alert(
        "Error",
        error instanceof Error ? error.message : "Failed to update water log locally.",
      );
    } finally {
      setIsUpdatingLog(false);
    }
  };

  const deleteWaterLogLocally = async (log: WaterLog) => {
    const clerkUserId = getClerkUserId();
    if (!clerkUserId) {
      Alert.alert("Error", "User not authenticated.");
      return;
    }

    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      await deleteWaterLog(clerkUserId, log.id);
      await loadHomeData();
    } catch (error) {
      console.error("Error deleting local water log:", error);
      Alert.alert(
        "Error",
        error instanceof Error ? error.message : "Failed to delete water log locally.",
      );
    }
  };

  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await loadHomeData();
  }, [loadHomeData]);

  const hydrationPercentage = calculateHydrationPercentage();

  // Celebrate completing 100% goal
  useEffect(() => {
    if (hydrationPercentage >= 100) {
      if (prevPercentageRef.current !== null && prevPercentageRef.current < 100) {
        setShowConfetti(true);
      }
    }
    prevPercentageRef.current = hydrationPercentage;
  }, [hydrationPercentage]);

  const displayName = profileName;
  const userInitial = displayName ? displayName.trim().charAt(0).toUpperCase() : "";

  return (
    <View className="flex-1 bg-[#FAFAFA]">
      <ScrollView
        className="flex-1 bg-[#FAFAFA]"
        contentContainerStyle={{ paddingBottom: 100 }}
        refreshControl={
          <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />
        }
      >
      <View className="flex flex-col flex-1 justify-start px-6 pt-2 pb-6">
        <View className="flex flex-row w-full items-center justify-between mb-8">
          <View className="flex-1 pr-4">
            <Text
              className="text-[#27272A] text-2xl"
              font="fustat-bold"
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              Hi {displayName.trim().split(/\s+/)[0] || "User"}!
            </Text>
            <Text className="text-[#71717A] text-sm mt-0.5">
              {formatDate()}
            </Text>
          </View>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => router.push("/profile")}
            style={{
              width: 48,
              height: 48,
              borderRadius: 24,
              shadowColor: "#0090C8",
              shadowOffset: { width: 0, height: 2 },
              shadowOpacity: 0.2,
              shadowRadius: 4,
              elevation: 3,
            }}
          >
            <LinearGradient
              colors={["#00D2FF", "#0090C8"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={{
                width: 48,
                height: 48,
                borderRadius: 24,
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
              }}
            >
              {user?.hasImage && user?.imageUrl ? (
                <Image
                  source={{ uri: user.imageUrl }}
                  style={{ width: 48, height: 48, borderRadius: 24 }}
                />
              ) : (
                <View
                  style={{
                    width: 48,
                    height: 48,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {userInitial ? (
                    <Text
                      style={{
                        color: "#FFFFFF",
                        fontSize: 22,
                        textAlign: "center",
                        textAlignVertical: "center",
                        includeFontPadding: false,
                      }}
                      font="fredoka"
                    >
                      {userInitial}
                    </Text>
                  ) : (
                    <FontAwesome name="user" size={20} color="white" />
                  )}
                </View>
              )}
            </LinearGradient>
          </TouchableOpacity>
        </View>

        <View className="flex flex-col align-middle w-full">
          {isLoading && cups.length === 0 && dailyStats.total_ml === 0 ? (
            <View className="bg-[#EEFAFF] flex justify-center items-center rounded-full size-60 shadow-2xl border-4 border-white overflow-hidden self-center">
              <ActivityIndicator size="large" color="#0090C8" />
            </View>
          ) : (
            <WaterWaveCircle percentage={hydrationPercentage} size={240}>
              <Text className="text-center justify-center text-Color-Solid-Color-Default-default-800 text-4xl font-extrabold">
                {hydrationPercentage}%
              </Text>
              <Text className="self-stretch text-center justify-center text-Color-Solid-Color-Default-default-700 text-lg font-normal uppercase">
                HYDRATED
              </Text>
            </WaterWaveCircle>
          )}
          <Text className="text-[#71717A] text-2xl font-normal my-8 self-center">
            <Text className="text-[#3F3F46] text-2xl font-extrabold">
              {dailyStats.total_ml}
            </Text>{" "}
            / {dailyGoal} ml
          </Text>

          {isLoading && cups.length === 0 ? (
            <View className="py-8 items-center">
              <ActivityIndicator size="small" color="#0090C8" />
            </View>
          ) : (
            <>
              <FlatList
                data={cups}
                numColumns={2}
                columnWrapperStyle={{ gap: 16 }}
                contentContainerStyle={{ gap: 16 }}
                scrollEnabled={false}
                renderItem={({ item }) => (
                  <Quickadd
                    amount={`${item.volume} ml`}
                    title={item.name}
                    onPress={() => handleAddWaterFromCup(item)}
                  />
                )}
                keyExtractor={(item) => item.id.toString()}
                ListEmptyComponent={
                  <View className="w-full py-4 items-center">
                    <Text className="text-[#A1A1AA] text-base">
                      No cups added yet. Add one in the profile!
                    </Text>
                  </View>
                }
              />

              <Btn
                label="Custom Amount"
                leftIcon={<Entypo name="plus" size={24} color="white" />}
                textStyles="text-white"
                styles="bg-[#0090C8] w-full mt-6 mb-8"
                action={() => setModalVisible(true)}
              />
            </>
          )}
        </View>

        <View className="self-stretch p-6 bg-white rounded-2xl border border-[#E4E4E7] inline-flex flex-col justify-start items-start gap-6">
          <Text className="self-stretch justify-center text-Color-Solid-Color-Default-default-800 text-xl font-bold font-['Fustat']">
            Today&apos;s Activity
          </Text>

          {isLoading && waterLogs.length === 0 ? (
            <View className="w-full py-4 items-center">
              <ActivityIndicator size="small" color="#0090C8" />
            </View>
          ) : waterLogs.length > 0 ? (
            <View className="flex flex-col gap-2 w-full">
              {waterLogs.map((log) => (
                <Activity
                  key={log.id}
                  amount={`${log.amount_ml} ml`}
                  time={formatTime(log.logged_at)}
                  onEdit={() => handleEditLog(log)}
                  onDelete={() => handleDeleteLog(log)}
                />
              ))}
            </View>
          ) : (
            <Text className="text-[#A1A1AA] text-base">
              No water logged yet. Start hydrating!
            </Text>
          )}
        </View>

        <CustomAmountModal
          visible={modalVisible}
          onClose={() => setModalVisible(false)}
          onAdd={handleAddCustomWater}
          unit={"ml"}
          showNote={false}
        />

        <Modal
          visible={editingLog !== null}
          transparent
          animationType="fade"
          onRequestClose={() => setEditingLog(null)}
        >
          <View className="flex-1 bg-black/60 justify-center items-center px-8">
            <View className="w-full rounded-2xl bg-white p-6">
              <Text className="text-[#27272A] text-xl mb-5" font="fustat-bold">
                Edit water record
              </Text>
              <TextInput
                value={editAmount}
                onChangeText={setEditAmount}
                keyboardType="numeric"
                placeholder="Amount in ml"
                placeholderTextColor="#A1A1AA"
                className="mb-4 rounded-xl border border-[#E4E4E7] px-4 py-3 text-[#27272A]"
              />
              <TextInput
                value={editNote}
                onChangeText={setEditNote}
                placeholder="Note (optional)"
                placeholderTextColor="#A1A1AA"
                className="mb-5 rounded-xl border border-[#E4E4E7] px-4 py-3 text-[#27272A]"
              />
              <View className="flex-row gap-3">
                <TouchableOpacity
                  onPress={() => setEditingLog(null)}
                  disabled={isUpdatingLog}
                  className="flex-1 items-center rounded-xl border border-[#D4D4D8] py-3"
                >
                  <Text className="text-[#52525B]" font="fustat-semibold">
                    Cancel
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => void saveEditedLog()}
                  disabled={isUpdatingLog}
                  className="flex-1 items-center rounded-xl bg-[#0090C8] py-3"
                >
                  <Text className="text-white" font="fustat-semibold">
                    {isUpdatingLog ? "Saving..." : "Save"}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      </View>
    </ScrollView>

    <Confetti
      trigger={showConfetti}
      onComplete={() => setShowConfetti(false)}
    />
  </View>
  );
};

export default Home;
