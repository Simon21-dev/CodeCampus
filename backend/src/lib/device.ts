/** Turns a User-Agent into the short device description shown in login records. */
export function describeDevice(ua: string | null | undefined) {
  const s = ua ?? "";
  const secure = /CodeCampusSecure\//.test(s);
  const tablet = /iPad|Tablet/.test(s) || (/Android/.test(s) && !/Mobile/.test(s));
  const phone = !tablet && /Android|iPhone|iPod|Mobile/.test(s);
  const app = secure ? "CodeCampus Secure"
    : /Edg(A|iOS)?\//.test(s) ? "Edge" : /OPR\/|SamsungBrowser\//.test(s) ? (/OPR\//.test(s) ? "Opera" : "Samsung Internet")
    : /Firefox\/|FxiOS\//.test(s) ? "Firefox" : /Chrome\/|CriOS\//.test(s) ? "Chrome" : /Safari\//.test(s) ? "Safari" : "Unknown app";
  const os = /Windows/.test(s) ? "Windows" : /Android/.test(s) ? "Android" : /iPhone|iPad|iPod/.test(s) ? "iOS"
    : /Mac OS/.test(s) ? "macOS" : /Linux/.test(s) ? "Linux" : "unknown system";
  return {
    client: secure ? "SECURE_APP" : "BROWSER",
    deviceType: tablet ? "TABLET" : phone ? "PHONE" : "LAPTOP",
    deviceName: `${app} on ${os}`,
  };
}
