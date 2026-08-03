import React, { useCallback, useEffect, useState } from "react";
import { LogOut, AlertTriangle, RefreshCw } from "lucide-react";
import { Link, useLocation } from "react-router";
import { apiClient } from "../../../utils/apiClient";
import { getRoleByBackendValue } from "../../../config/roles";
import { ROUTES, getLogoutRedirectPath, TRAINING_LOCK_MESSAGE } from "../constants/routes";
import { useConfirm } from "../shared/contexts/ConfirmContext";
import { useExperiment } from "../contexts/ExperimentContext.zustand";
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
  const { ui } = useExperiment();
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
    if (ui.isTrainingLocked) return;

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
      if (ui.isTrainingLocked) e.preventDefault();
    },
    [ui.isTrainingLocked],
  );

  const guardedProps = {
    onClick: handleGuardedClick,
    title: ui.isTrainingLocked ? TRAINING_LOCK_MESSAGE : undefined,
    'aria-disabled': ui.isTrainingLocked || undefined,
  } as const;

  const navLinkClass = ui.isTrainingLocked
    ? "px-2 py-2 sm:px-4 rounded-lg transition-colors font-medium text-gray-400 bg-gray-100 cursor-not-allowed"
    : "px-2 py-2 sm:px-4 rounded-lg transition-colors font-medium text-gray-600 hover:text-gray-900 hover:bg-gray-100";

  return (
    <header className="fixed inset-x-0 top-0 z-50 h-16 w-full border-b border-gray-200 bg-white shadow-sm sm:h-20">
      <div className="flex h-full min-w-0 items-center justify-between gap-2 px-3 sm:px-6">
        <div className="min-w-0 flex-shrink">
          <h1
            className="truncate text-base font-bold text-gray-900 xl:text-xl"
            aria-label="面向企业的需求预测与生产计划决策虚拟仿真系统"
          >
            <span className="hidden xl:inline">
              面向企业的需求预测与生产计划决策虚拟仿真系统
            </span>
            <span className="xl:hidden" aria-hidden="true">
              需求预测实验
            </span>
          </h1>
        </div>

        <div className="flex min-w-0 flex-shrink-0 items-center gap-1 sm:gap-4">
          <Link
            to={ROUTES.INTRODUCTION}
            state={introductionState}
            {...guardedProps}
            aria-label="实验介绍"
            className={navLinkClass}
          >
            <span className="hidden sm:inline">实验介绍</span>
            <span className="sm:hidden" aria-hidden="true">介绍</span>
          </Link>

          <Link
            to={ROUTES.PROFILE}
            state={profileState}
            {...guardedProps}
            aria-label="个人信息"
            className={navLinkClass}
          >
            <span className="hidden sm:inline">个人信息</span>
            <span className="sm:hidden" aria-hidden="true">资料</span>
          </Link>

          {!loading && user?.must_change_password && (
            <Link
              to={ROUTES.PROFILE}
              state={profileState}
              {...guardedProps}
              className={`hidden items-center space-x-2 rounded-lg border px-3 py-2 transition-colors lg:flex ${
                ui.isTrainingLocked
                  ? "bg-gray-100 border-gray-200 text-gray-400 cursor-not-allowed"
                  : "bg-amber-50 border-amber-200 hover:bg-amber-100"
              }`}
            >
              <AlertTriangle
                size={16}
                className={`flex-shrink-0 ${ui.isTrainingLocked ? "text-gray-400" : "text-amber-600"}`}
              />
              <span className={`text-sm font-medium ${ui.isTrainingLocked ? "text-gray-400" : "text-amber-800"}`}>
                请尽快修改初始密码
              </span>
            </Link>
          )}

          <div className="flex min-w-0 items-center gap-1 border-l pl-2 sm:gap-3 sm:pl-4">
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-purple-600">
                <span className="text-white text-sm font-semibold">
                  {loading ? "?" : getAvatarInitial()}
                </span>
              </div>
              <div className="hidden min-w-0 text-sm md:block">
                <p className="max-w-32 truncate font-medium text-gray-900">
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
              disabled={ui.isTrainingLocked}
              title={ui.isTrainingLocked ? TRAINING_LOCK_MESSAGE : undefined}
              aria-label="退出登录"
              className={`p-2 rounded-lg transition-colors ${
                ui.isTrainingLocked
                  ? "text-gray-400 bg-gray-100 cursor-not-allowed"
                  : "text-gray-600 hover:text-gray-900 hover:bg-gray-100"
              }`}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
      {error && !loading && (
        <div
          className="absolute inset-x-0 top-full flex items-center gap-2 border-b border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900 shadow-sm md:hidden"
          role="alert"
        >
          <AlertTriangle className="h-4 w-4 flex-shrink-0 text-red-600" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate" title={error}>
            用户信息加载失败：{error}
          </span>
          <button
            type="button"
            onClick={() => setProfileLoadAttempt((attempt) => attempt + 1)}
            className="inline-flex flex-shrink-0 items-center gap-1 rounded border border-red-300 bg-white px-2 py-1 font-medium text-red-800"
            aria-label="重试加载用户信息（移动端）"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            重试
          </button>
        </div>
      )}
    </header>
  );
};

export default Header;
