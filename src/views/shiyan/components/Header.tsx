import React, { useCallback, useEffect, useState } from "react";
import { LogOut, AlertTriangle } from "lucide-react";
import { Link, useLocation } from "react-router";
import { apiClient } from "../../../utils/apiClient";
import { getRoleByBackendValue } from "../../../config/roles";
import { ROUTES, getLogoutRedirectPath, TRAINING_LOCK_MESSAGE } from "../constants/routes";
import { useConfirm } from "../shared/contexts/ConfirmContext";
import { useExperimentStore } from "../contexts/ExperimentContext.zustand";
import { clearSession } from "../../../utils/session";

interface UserSummary {
  user_id: number;
  username: string;
  full_name: string;
  email: string;
  role: string;
  phone_number?: string | null;
  created_at: string;
  must_change_password?: boolean;
}

const Header: React.FC = () => {
  const location = useLocation();
  const isTrainingLocked = useExperimentStore(store => store.ui.isTrainingLocked);
  const currentPath =
    location.pathname + (location.search || "") + (location.hash || "");
  const introductionState =
    location.pathname === "/introduction" ? undefined : { from: currentPath };
  const profileState =
    location.pathname === "/profile" ? undefined : { from: currentPath };
  const [user, setUser] = useState<UserSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [profileLoadAttempt, setProfileLoadAttempt] = useState(0);
  const { confirm } = useConfirm();

  useEffect(() => {
    let active = true;

    const fetchProfile = async () => {
      setLoading(true);
      setError(null);
      try {
        const profile = await apiClient.get<UserSummary>("/users/me");
        if (!active) return;
        setUser(profile);
      } catch (err) {
        if (!active) return;
        console.error("Failed to load user profile", err);
        setError(err instanceof Error ? err.message : "获取用户信息失败");
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    void fetchProfile();

    return () => {
      active = false;
    };
  }, [profileLoadAttempt]);

  const handleLogout = async () => {
    if (isTrainingLocked) return;

    const isConfirmed = await confirm({
      title: "确认退出",
      message: "您确定要退出系统吗？未保存的实验进度可能会丢失。",
      confirmText: "退出",
      cancelText: "取消",
      variant: "danger",
    });

    if (!isConfirmed) return;

    clearSession();
    window.location.href = getLogoutRedirectPath();
  };

  const roleDisplay = user
    ? getRoleByBackendValue(user.role)?.displayName ?? user.role
    : null;

  // 获取显示名称
  const displayName = user?.username || (error ? "用户信息暂不可用" : "未知用户");

  // 获取头像首字符
  const getAvatarInitial = () => {
    if (user?.full_name) {
      return user.full_name.charAt(0);
    }
    if (user?.username) {
      return user.username.charAt(0);
    }
    return "?";
  };

  const handleGuardedClick = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>) => {
      if (isTrainingLocked) e.preventDefault();
    },
    [isTrainingLocked],
  );

  const guardedProps = {
    onClick: handleGuardedClick,
    title: isTrainingLocked ? TRAINING_LOCK_MESSAGE : undefined,
    'aria-disabled': isTrainingLocked || undefined,
  } as const;

  const navLinkClass = isTrainingLocked
    ? "shrink-0 whitespace-nowrap rounded-lg bg-gray-100 px-2 min-[640px]:px-4 py-2 font-medium text-gray-400 transition-colors cursor-not-allowed"
    : "shrink-0 whitespace-nowrap rounded-lg px-2 min-[640px]:px-4 py-2 font-medium text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-900";

  return (
    <header className="fixed inset-x-0 top-0 z-50 h-20 w-full border-b border-gray-200 bg-white shadow-sm">
      <div className="flex h-full min-w-0 items-center justify-between gap-2 px-3 min-[640px]:px-6">
        <div className="sr-only min-[1280px]:not-sr-only min-[1280px]:min-w-0 min-[1280px]:shrink">
          <h1
            className="truncate text-xl font-bold text-gray-900"
          >
            面向企业的需求预测与生产计划决策虚拟仿真系统
          </h1>
        </div>

        <div className="flex min-w-0 flex-1 items-center justify-end gap-1 min-[640px]:gap-4 min-[1280px]:flex-none">
          <Link
            to={ROUTES.INTRODUCTION}
            state={introductionState}
            {...guardedProps}
            aria-label="实验介绍"
            className={navLinkClass}
          >
            实验介绍
          </Link>

          <Link
            to={ROUTES.PROFILE}
            state={profileState}
            {...guardedProps}
            aria-label="个人信息"
            className={navLinkClass}
          >
            个人信息
          </Link>

          {!loading && user?.must_change_password && (
            <Link
              to={ROUTES.PROFILE}
              state={profileState}
              {...guardedProps}
              aria-label="请尽快修改初始密码"
              className={`flex shrink-0 items-center min-[768px]:space-x-2 rounded-lg border px-2 min-[768px]:px-3 py-2 transition-colors ${
                isTrainingLocked
                  ? "bg-gray-100 border-gray-200 text-gray-400 cursor-not-allowed"
                  : "bg-amber-50 border-amber-200 hover:bg-amber-100"
              }`}
            >
              <AlertTriangle
                size={16}
                className={`flex-shrink-0 ${isTrainingLocked ? "text-gray-400" : "text-amber-600"}`}
              />
              <span className={`hidden min-[768px]:inline text-sm font-medium ${isTrainingLocked ? "text-gray-400" : "text-amber-800"}`}>
                请尽快修改初始密码
              </span>
            </Link>
          )}

          <div className="flex min-w-0 items-center gap-1 min-[640px]:gap-3 border-l pl-2 min-[640px]:pl-4">
            <div className="flex min-w-0 items-center gap-3">
              <div className="hidden min-[640px]:flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-purple-600">
                <span className="text-white text-sm font-semibold">
                  {loading ? "?" : getAvatarInitial()}
                </span>
              </div>
              <div className="block min-w-0 text-sm">
                <p className="max-w-24 min-[640px]:max-w-32 truncate font-medium text-gray-900">
                  {loading ? "正在加载..." : displayName}
                </p>
                <p className="truncate text-gray-500">
                  {loading ? "" : roleDisplay || ""}
                </p>
                {error && !loading && (
                  <div className="mt-1 flex items-center gap-2">
                    <p className="text-xs text-red-700">{error}</p>
                    <button
                      type="button"
                      onClick={() => setProfileLoadAttempt((attempt) => attempt + 1)}
                      className="text-xs font-medium text-blue-700 underline hover:text-blue-900"
                    >
                      重试加载用户信息
                    </button>
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              disabled={isTrainingLocked}
              title={isTrainingLocked ? TRAINING_LOCK_MESSAGE : undefined}
              aria-label="退出登录"
              className={`shrink-0 p-2 rounded-lg transition-colors ${
                isTrainingLocked
                  ? "text-gray-400 bg-gray-100 cursor-not-allowed"
                  : "text-gray-600 hover:text-gray-900 hover:bg-gray-100"
              }`}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};

export default Header;
