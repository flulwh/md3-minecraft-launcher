import { ApiError } from "../api/http";

/**
 * Turns a delete-instance failure into an actionable Chinese message.
 *
 * The backend refuses destructive operations while an install session or a
 * live game process exists (409 INSTALL_IN_PROGRESS / LAUNCH_FAILED). Those
 * raw English errors used to be swallowed by the dialogs, so clicking 删除
 * looked like a dead button; surface the concrete next step instead.
 */
export function describeDeleteError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "INSTALL_IN_PROGRESS") {
      return "实例正在安装，请先取消安装或等待安装完成后再删除";
    }
    if (err.code === "LAUNCH_FAILED") {
      return "实例正在运行，请先停止游戏后再删除";
    }
    if (err.message) return err.message;
  }
  if (err instanceof Error && err.message) return err.message;
  return "删除失败，请稍后重试";
}
