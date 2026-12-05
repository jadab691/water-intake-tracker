import { useAuth as useClerkAuth, useUser as useClerkUser } from "@clerk/expo";
import * as SecureStore from "expo-secure-store";
import React, { createContext, useContext, useEffect, useState } from "react";

const REVIEWER_KEY = "is_google_reviewer_mode";
const OFFLINE_USER_KEY = "offline_user_identity";

/**
 * Hardcoded credentials dedicated for Google Play Store review.
 * Allows reviewers to enter directly with username/password without OTP or 2FA.
 */
export const REVIEWER_CREDENTIALS = {
  username: "reviewer@quadiz.com",
  alternativeUsername: "reviewer",
  password: "SmartHydrate2026!",
  userId: "user_google_reviewer",
  firstName: "Google",
  lastName: "Reviewer",
  fullName: "Google Reviewer",
  email: "reviewer@quadiz.com",
} as const;

export type AppUser = {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  hasImage?: boolean;
  imageUrl?: string;
};

type CachedUserIdentity = Pick<
  AppUser,
  "id" | "firstName" | "lastName" | "fullName"
>;

type AuthContextType = {
  isSignedIn: boolean;
  isLoaded: boolean;
  user: AppUser | null;
  isReviewer: boolean;
  loginAsReviewer: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType>({
  isSignedIn: false,
  isLoaded: false,
  user: null,
  isReviewer: false,
  loginAsReviewer: async () => {},
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const clerkAuth = useClerkAuth({ treatPendingAsSignedOut: false });
  const clerkUser = useClerkUser();
  const clerkUserId = clerkUser.user?.id;
  const clerkFirstName = clerkUser.user?.firstName || "";
  const clerkLastName = clerkUser.user?.lastName || "";
  const clerkFullName =
    clerkUser.user?.fullName || clerkUser.user?.firstName || "";
  const [isReviewer, setIsReviewer] = useState(false);
  const [isCheckingReviewer, setIsCheckingReviewer] = useState(true);
  const [cachedUser, setCachedUser] = useState<CachedUserIdentity | null>(null);
  const [isCheckingCachedUser, setIsCheckingCachedUser] = useState(true);

  useEffect(() => {
    const checkReviewer = async () => {
      try {
        const val = await SecureStore.getItemAsync(REVIEWER_KEY);
        setIsReviewer(val === "true");
      } catch {
        setIsReviewer(false);
      } finally {
        setIsCheckingReviewer(false);
      }
    };
    checkReviewer();

    const checkCachedUser = async () => {
      try {
        const value = await SecureStore.getItemAsync(OFFLINE_USER_KEY);
        if (value) {
          const parsed: unknown = JSON.parse(value);
          if (
            parsed &&
            typeof parsed === "object" &&
            "id" in parsed &&
            typeof parsed.id === "string" &&
            "firstName" in parsed &&
            typeof parsed.firstName === "string" &&
            "lastName" in parsed &&
            typeof parsed.lastName === "string" &&
            "fullName" in parsed &&
            typeof parsed.fullName === "string"
          ) {
            setCachedUser({
              id: parsed.id,
              firstName: parsed.firstName,
              lastName: parsed.lastName,
              fullName: parsed.fullName,
            });
          }
        }
      } catch (error) {
        console.error("Could not load cached offline identity:", error);
      } finally {
        setIsCheckingCachedUser(false);
      }
    };
    void checkCachedUser();
  }, []);

  useEffect(() => {
    if (!clerkAuth.isSignedIn || !clerkUserId) return;

    const identity: CachedUserIdentity = {
      id: clerkUserId,
      firstName: clerkFirstName,
      lastName: clerkLastName,
      fullName: clerkFullName,
    };
    void SecureStore.setItemAsync(OFFLINE_USER_KEY, JSON.stringify(identity)).catch(
      (error: unknown) => {
        console.error("Could not save offline identity:", error);
      },
    );
  }, [
    clerkAuth.isSignedIn,
    clerkFirstName,
    clerkFullName,
    clerkLastName,
    clerkUserId,
  ]);

  const loginAsReviewer = async () => {
    await SecureStore.setItemAsync(REVIEWER_KEY, "true");
    setIsReviewer(true);
  };

  const signOut = async () => {
    await SecureStore.deleteItemAsync(OFFLINE_USER_KEY);
    setCachedUser(null);
    if (isReviewer) {
      await SecureStore.deleteItemAsync(REVIEWER_KEY);
      setIsReviewer(false);
    }
    if (clerkAuth.isSignedIn) {
      await clerkAuth.signOut();
    }
  };

  const isLoaded =
    isReviewer ||
    (clerkAuth.isLoaded && !isCheckingReviewer) ||
    !isCheckingCachedUser;
  const isSignedIn =
    isReviewer || Boolean(clerkAuth.isSignedIn) || Boolean(cachedUser);

  let user: AppUser | null = null;
  if (isReviewer) {
    user = {
      id: REVIEWER_CREDENTIALS.userId,
      firstName: REVIEWER_CREDENTIALS.firstName,
      lastName: REVIEWER_CREDENTIALS.lastName,
      fullName: REVIEWER_CREDENTIALS.fullName,
      hasImage: false,
      imageUrl: undefined,
    };
  } else if (clerkUser.user) {
    user = {
      id: clerkUser.user.id,
      firstName: clerkUser.user.firstName || "",
      lastName: clerkUser.user.lastName || "",
      fullName: clerkUser.user.fullName || clerkUser.user.firstName || "",
      hasImage: Boolean(clerkUser.user.hasImage),
      imageUrl: clerkUser.user.imageUrl,
    };
  } else if (cachedUser) {
    user = {
      ...cachedUser,
      hasImage: false,
      imageUrl: undefined,
    };
  }

  return (
    <AuthContext.Provider
      value={{
        isSignedIn,
        isLoaded,
        user,
        isReviewer,
        loginAsReviewer,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAppAuth() {
  return useContext(AuthContext);
}
