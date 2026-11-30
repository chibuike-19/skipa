// "Chrome on Android" for the details attached to a support message (HP-08). Only the browser and
// system names: nothing that identifies the phone.
export function describeDevice(ua: string = navigator.userAgent): string {
  const browser = /SamsungBrowser/.test(ua)
    ? 'Samsung Internet'
    : /CriOS|Chrome\//.test(ua)
      ? 'Chrome'
      : /FxiOS|Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'a browser';
  const os = /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/.test(ua)
      ? 'iPhone'
      : /Mac OS X/.test(ua)
        ? 'Mac'
        : /Windows/.test(ua)
          ? 'Windows'
          : 'a computer';
  return `${browser} on ${os}`;
}
