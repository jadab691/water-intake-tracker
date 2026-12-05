import {
  openDatabaseAsync,
  type SQLiteDatabase,
} from "expo-sqlite";

export type AppUserIdentity = {
  id: string;
  name: string;
};

export type LocalProfile = {
  userId: string;
  name: string;
  gender: string;
  weightKg: number | null;
  dailyGoalMl: number;
};

export type LocalCup = {
  id: number;
  name: string;
  volume: number;
  unit: string;
};

export type LocalWaterLog = {
  id: number;
  amount_ml: number;
  logged_at: string;
  notes: string;
};

export type DailyHydration = {
  total_ml: number;
  goal_met: boolean;
  log_count: number;
};

export type LocalAchievement = {
  badgeId: string;
  title: string;
  target: number;
  progress: number;
  completed: boolean;
  unlockDate: string | null;
};

export type ProfilePatch = {
  name?: string;
  gender?: string;
  weightKg?: number;
  dailyGoalMl?: number;
};

type ProfileRow = {
  user_id: string;
  name: string;
  gender: string;
  weight_kg: number | null;
  daily_goal_ml: number;
};

type CupRow = {
  id: number;
  name: string;
  volume_ml: number;
  unit: string;
};

type WaterLogRow = {
  id: number;
  amount_ml: number;
  logged_at: string;
  notes: string;
};

type AchievementRow = {
  badge_id: string;
  title: string;
  target: number;
  progress: number;
  completed: number;
  unlock_date: string | null;
};

const DATABASE_NAME = "smart-hydrate.db";
const SCHEMA_VERSION = 2;
const DEFAULT_CUPS = [
  { name: "Glass", volume: 250, unit: "ml" },
  { name: "Bottle", volume: 500, unit: "ml" },
];
const STREAK_BADGES = [
  { badgeId: "3-days", title: "3-days Streak", target: 3 },
  { badgeId: "7-days", title: "7-days Streak", target: 7 },
  { badgeId: "15-days", title: "15-days Streak", target: 15 },
  { badgeId: "30-days", title: "30-days Streak", target: 30 },
  { badgeId: "60-days", title: "60-days Streak", target: 60 },
  { badgeId: "90-days", title: "90-days Streak", target: 90 },
];

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS user_profiles (
    user_id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    gender TEXT NOT NULL DEFAULT '',
    weight_kg REAL,
    daily_goal_ml INTEGER NOT NULL DEFAULT 2000 CHECK (daily_goal_ml > 0),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS cups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    volume_ml INTEGER NOT NULL CHECK (volume_ml > 0),
    unit TEXT NOT NULL DEFAULT 'ml'
  );

  CREATE UNIQUE INDEX IF NOT EXISTS cups_unique_name_volume
    ON cups (user_id, name COLLATE NOCASE, volume_ml);

  CREATE TABLE IF NOT EXISTS water_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
    dedupe_key TEXT NOT NULL,
    amount_ml INTEGER NOT NULL CHECK (amount_ml > 0),
    logged_at TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    UNIQUE (user_id, dedupe_key)
  );

  CREATE INDEX IF NOT EXISTS water_logs_user_logged_at
    ON water_logs (user_id, logged_at DESC);

  CREATE TABLE IF NOT EXISTS user_preferences (
    user_id TEXT NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
    preference_key TEXT NOT NULL,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, preference_key)
  );

  CREATE TABLE IF NOT EXISTS achievements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
    badge_id TEXT NOT NULL,
    title TEXT NOT NULL,
    target INTEGER NOT NULL DEFAULT 0,
    progress INTEGER NOT NULL DEFAULT 0,
    completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
    unlock_date TEXT,
    UNIQUE (user_id, badge_id)
  );
`;

const MIGRATE_V1_TO_V2 = `
  ALTER TABLE user_profiles DROP COLUMN email;
  DROP TABLE IF EXISTS migration_status;
  ALTER TABLE achievements RENAME TO achievements_v1;
  CREATE TABLE achievements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
    badge_id TEXT NOT NULL,
    title TEXT NOT NULL,
    target INTEGER NOT NULL DEFAULT 0,
    progress INTEGER NOT NULL DEFAULT 0,
    completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
    unlock_date TEXT,
    UNIQUE (user_id, badge_id)
  );
  INSERT INTO achievements
    (id, user_id, badge_id, title, target, progress, completed, unlock_date)
  SELECT id, user_id, badge_id, title, target, progress, completed, unlock_date
  FROM achievements_v1;
  DROP TABLE achievements_v1;
`;

let databasePromise: Promise<SQLiteDatabase> | undefined;

async function getDatabase(): Promise<SQLiteDatabase> {
  if (!databasePromise) {
    databasePromise = (async () => {
      const database = await openDatabaseAsync(DATABASE_NAME);
      await database.execAsync("PRAGMA foreign_keys = ON;");

      const versionRow = await database.getFirstAsync<{ user_version: number }>(
        "PRAGMA user_version;",
      );
      if ((versionRow?.user_version ?? 0) < SCHEMA_VERSION) {
        await database.withTransactionAsync(async () => {
          if (versionRow?.user_version === 1) {
            await database.execAsync(MIGRATE_V1_TO_V2);
          }
          await database.execAsync(SCHEMA);
          await database.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION};`);
        });
      } else {
        await database.execAsync(SCHEMA);
      }

      return database;
    })().catch((error: unknown) => {
      databasePromise = undefined;
      throw error;
    });
  }

  return databasePromise;
}

function requireUserId(userId: string): string {
  const normalized = userId.trim();
  if (!normalized) {
    throw new Error("A signed-in user ID is required for local data.");
  }
  return normalized;
}

function profileFromRow(row: ProfileRow): LocalProfile {
  return {
    userId: row.user_id,
    name: row.name,
    gender: row.gender,
    weightKg: row.weight_kg,
    dailyGoalMl: row.daily_goal_ml,
  };
}

function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function startOfLocalDay(value: Date): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

function mapWaterLog(row: WaterLogRow): LocalWaterLog {
  return {
    id: row.id,
    amount_ml: row.amount_ml,
    logged_at: row.logged_at,
    notes: row.notes,
  };
}

export async function initializeUserData(identity: AppUserIdentity): Promise<void> {
  const userId = requireUserId(identity.id);
  const name = identity.name.trim();
  const now = new Date().toISOString();
  const database = await getDatabase();

  await database.withTransactionAsync(async () => {
    const profileInsert = await database.runAsync(
      `INSERT OR IGNORE INTO user_profiles
        (user_id, name, created_at, updated_at)
       VALUES (?, ?, ?, ?)`,
      userId,
      name,
      now,
      now,
    );
    await database.runAsync(
      `UPDATE user_profiles SET
         name = CASE WHEN name = '' THEN ? ELSE name END,
         updated_at = ?
       WHERE user_id = ?`,
      name,
      now,
      userId,
    );

    if (profileInsert.changes > 0) {
      for (const cup of DEFAULT_CUPS) {
        await database.runAsync(
          "INSERT INTO cups (user_id, name, volume_ml, unit) VALUES (?, ?, ?, ?)",
          userId,
          cup.name,
          cup.volume,
          cup.unit,
        );
      }
    }
  });
}

export async function getUserProfile(userId: string): Promise<LocalProfile> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<ProfileRow>(
    `SELECT user_id, name, gender, weight_kg, daily_goal_ml
     FROM user_profiles WHERE user_id = ?`,
    requireUserId(userId),
  );
  if (!row) {
    throw new Error("Local profile is not initialized for this user.");
  }
  return profileFromRow(row);
}

export async function updateUserProfile(
  userId: string,
  patch: ProfilePatch,
): Promise<LocalProfile> {
  const database = await getDatabase();
  const id = requireUserId(userId);
  const fields: string[] = [];
  const values: (string | number)[] = [];

  if (patch.name !== undefined) {
    fields.push("name = ?");
    values.push(patch.name.trim());
  }
  if (patch.gender !== undefined) {
    fields.push("gender = ?");
    values.push(patch.gender);
  }
  if (patch.weightKg !== undefined) {
    if (!Number.isFinite(patch.weightKg) || patch.weightKg <= 0) {
      throw new Error("Weight must be a positive number.");
    }
    fields.push("weight_kg = ?");
    values.push(patch.weightKg);
  }
  if (patch.dailyGoalMl !== undefined) {
    if (!Number.isInteger(patch.dailyGoalMl) || patch.dailyGoalMl <= 0) {
      throw new Error("Daily hydration goal must be a positive whole number.");
    }
    fields.push("daily_goal_ml = ?");
    values.push(patch.dailyGoalMl);
  }

  if (fields.length > 0) {
    fields.push("updated_at = ?");
    values.push(new Date().toISOString(), id);
    await database.runAsync(
      `UPDATE user_profiles SET ${fields.join(", ")} WHERE user_id = ?`,
      ...values,
    );
  }

  return getUserProfile(id);
}

export async function getCups(userId: string): Promise<LocalCup[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<CupRow>(
    `SELECT id, name, volume_ml, unit FROM cups
     WHERE user_id = ? ORDER BY id ASC`,
    requireUserId(userId),
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    volume: row.volume_ml,
    unit: row.unit,
  }));
}

export async function addCup(
  userId: string,
  name: string,
  volumeMl: number,
): Promise<LocalCup> {
  const database = await getDatabase();
  const id = requireUserId(userId);
  const trimmedName = name.trim();
  if (!trimmedName || !Number.isInteger(volumeMl) || volumeMl <= 0) {
    throw new Error("A cup name and positive whole-number capacity are required.");
  }

  const result = await database.runAsync(
    "INSERT INTO cups (user_id, name, volume_ml, unit) VALUES (?, ?, ?, 'ml')",
    id,
    trimmedName,
    volumeMl,
  );
  return {
    id: Number(result.lastInsertRowId),
    name: trimmedName,
    volume: volumeMl,
    unit: "ml",
  };
}

export async function deleteCup(userId: string, cupId: number): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    "DELETE FROM cups WHERE user_id = ? AND id = ?",
    requireUserId(userId),
    cupId,
  );
}

export async function addWaterLog(
  userId: string,
  amountMl: number,
  notes = "",
): Promise<LocalWaterLog> {
  const id = requireUserId(userId);
  if (!Number.isInteger(amountMl) || amountMl <= 0) {
    throw new Error("Water amount must be a positive whole number.");
  }

  const database = await getDatabase();
  const loggedAt = new Date().toISOString();
  const dedupeKey = `local:${loggedAt}:${Math.random().toString(36).slice(2)}`;
  const result = await database.runAsync(
    `INSERT INTO water_logs
      (user_id, dedupe_key, amount_ml, logged_at, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    id,
    dedupeKey,
    amountMl,
    loggedAt,
    notes,
    loggedAt,
  );
  return {
    id: Number(result.lastInsertRowId),
    amount_ml: amountMl,
    logged_at: loggedAt,
    notes,
  };
}

export async function deleteWaterLog(
  userId: string,
  logId: number,
): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    "DELETE FROM water_logs WHERE user_id = ? AND id = ?",
    requireUserId(userId),
    logId,
  );
}

export async function updateWaterLog(
  userId: string,
  logId: number,
  amountMl: number,
  notes: string,
): Promise<void> {
  if (!Number.isInteger(amountMl) || amountMl <= 0) {
    throw new Error("Water amount must be a positive whole number.");
  }
  const database = await getDatabase();
  await database.runAsync(
    "UPDATE water_logs SET amount_ml = ?, notes = ? WHERE user_id = ? AND id = ?",
    amountMl,
    notes.trim(),
    requireUserId(userId),
    logId,
  );
}

export async function getWaterLogs(userId: string): Promise<LocalWaterLog[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<WaterLogRow>(
    `SELECT id, amount_ml, logged_at, notes FROM water_logs
     WHERE user_id = ? ORDER BY logged_at DESC, id DESC`,
    requireUserId(userId),
  );
  return rows.map(mapWaterLog);
}

export async function getWaterLogsForDay(
  userId: string,
  day: Date = new Date(),
): Promise<LocalWaterLog[]> {
  const database = await getDatabase();
  const start = startOfLocalDay(day);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const rows = await database.getAllAsync<WaterLogRow>(
    `SELECT id, amount_ml, logged_at, notes FROM water_logs
     WHERE user_id = ? AND logged_at >= ? AND logged_at < ?
     ORDER BY logged_at DESC, id DESC`,
    requireUserId(userId),
    start.toISOString(),
    end.toISOString(),
  );
  return rows.map(mapWaterLog);
}

export async function getDailyHydration(
  userId: string,
  day: Date = new Date(),
): Promise<DailyHydration> {
  const [profile, logs] = await Promise.all([
    getUserProfile(userId),
    getWaterLogsForDay(userId, day),
  ]);
  const total = logs.reduce((sum, log) => sum + log.amount_ml, 0);
  return {
    total_ml: total,
    goal_met: total >= profile.dailyGoalMl,
    log_count: logs.length,
  };
}

export async function getWeeklyHydration(
  userId: string,
  day: Date = new Date(),
): Promise<{ date: string; day: string; value: number }[]> {
  const database = await getDatabase();
  const today = startOfLocalDay(day);
  const sunday = new Date(today);
  sunday.setDate(today.getDate() - today.getDay());
  const nextSunday = new Date(sunday);
  nextSunday.setDate(sunday.getDate() + 7);
  const rows = await database.getAllAsync<{ logged_at: string; amount_ml: number }>(
    `SELECT logged_at, amount_ml FROM water_logs
     WHERE user_id = ? AND logged_at >= ? AND logged_at < ?`,
    requireUserId(userId),
    sunday.toISOString(),
    nextSunday.toISOString(),
  );
  const totals = new Map<string, number>();
  for (const row of rows) {
    const key = dateKey(new Date(row.logged_at));
    totals.set(key, (totals.get(key) ?? 0) + row.amount_ml);
  }

  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(sunday);
    date.setDate(sunday.getDate() + index);
    const key = dateKey(date);
    return {
      date: key,
      day: date.toLocaleDateString("en-US", { weekday: "short" }),
      value: totals.get(key) ?? 0,
    };
  });
}

function getCurrentStreak(logs: LocalWaterLog[]): number {
  const loggedDays = new Set(
    logs.map((log) => dateKey(new Date(log.logged_at))),
  );
  const today = startOfLocalDay(new Date());
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  let cursor = loggedDays.has(dateKey(today)) ? today : yesterday;
  if (!loggedDays.has(dateKey(cursor))) {
    return 0;
  }

  let streak = 0;
  while (loggedDays.has(dateKey(cursor))) {
    streak += 1;
    cursor = new Date(cursor);
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export async function getAchievements(
  userId: string,
): Promise<LocalAchievement[]> {
  const id = requireUserId(userId);
  const database = await getDatabase();
  const logs = await getWaterLogs(id);
  const streak = getCurrentStreak(logs);
  const today = dateKey(new Date());

  await database.withTransactionAsync(async () => {
    for (const badge of STREAK_BADGES) {
      await database.runAsync(
        `INSERT INTO achievements
          (user_id, badge_id, title, target, progress, completed, unlock_date)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, badge_id) DO UPDATE SET
           progress = excluded.progress,
           completed = MAX(achievements.completed, excluded.completed),
           unlock_date = COALESCE(achievements.unlock_date, excluded.unlock_date)`,
        id,
        badge.badgeId,
        badge.title,
        badge.target,
        streak,
        streak >= badge.target ? 1 : 0,
        streak >= badge.target ? today : null,
      );
    }
  });

  const rows = await database.getAllAsync<AchievementRow>(
    `SELECT badge_id, title, target, progress, completed, unlock_date
     FROM achievements WHERE user_id = ? ORDER BY target ASC, id ASC`,
    id,
  );
  return rows.map((row) => ({
    badgeId: row.badge_id,
    title: row.title,
    target: row.target,
    progress: row.progress,
    completed: row.completed === 1,
    unlockDate: row.unlock_date,
  }));
}

export async function setUserPreference(
  userId: string,
  key: string,
  value: unknown,
): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    `INSERT INTO user_preferences (user_id, preference_key, value_json, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, preference_key) DO UPDATE SET
       value_json = excluded.value_json, updated_at = excluded.updated_at`,
    requireUserId(userId),
    key,
    JSON.stringify(value),
    new Date().toISOString(),
  );
}

export async function getUserPreference<T>(
  userId: string,
  key: string,
): Promise<T | null> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ value_json: string }>(
    "SELECT value_json FROM user_preferences WHERE user_id = ? AND preference_key = ?",
    requireUserId(userId),
    key,
  );
  return row ? (JSON.parse(row.value_json) as T) : null;
}
