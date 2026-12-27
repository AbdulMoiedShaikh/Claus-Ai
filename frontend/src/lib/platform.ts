export type DevicePlatform =
  | "macos"
  | "windows"
  | "android"
  | "ios"
  | "linux"
  | "unknown";

export function detectDevicePlatform(): DevicePlatform {
  if (typeof navigator === "undefined") return "unknown";

  const userAgent = navigator.userAgent.toLowerCase();
  const platform = navigator.platform.toLowerCase();
  if (userAgent.includes("android")) return "android";
  if (/iphone|ipad|ipod/.test(userAgent) || (platform === "macintel" && navigator.maxTouchPoints > 1)) {
    return "ios";
  }
  if (platform.includes("mac") || userAgent.includes("macintosh")) return "macos";
  if (platform.includes("win") || userAgent.includes("windows")) return "windows";
  if (platform.includes("linux") || userAgent.includes("linux")) return "linux";
  return "unknown";
}

export function platformLabel(platform: DevicePlatform): string {
  switch (platform) {
    case "macos":
      return "macOS";
    case "windows":
      return "Windows";
    case "android":
      return "Android";
    case "ios":
      return "iOS";
    case "linux":
      return "Linux";
    default:
      return "your device";
  }
}
