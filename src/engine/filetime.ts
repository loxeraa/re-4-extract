// Windows FILETIME (100-nanosecond intervals since January 1, 1601 UTC)

const EPOCH_AS_FILETIME = 116444736000000000n;
const HUNDREDS_OF_NS_PER_MS = 10000n;

export function dateToFiletime(date: Date): bigint {
  const msSinceUnixEpoch = BigInt(date.getTime());
  return EPOCH_AS_FILETIME + msSinceUnixEpoch * HUNDREDS_OF_NS_PER_MS;
}

export function filetimeToDate(filetime: bigint): Date | null {
  if (filetime <= 0n || filetime < EPOCH_AS_FILETIME) {
    return null;
  }
  const msSinceUnixEpoch = (filetime - EPOCH_AS_FILETIME) / HUNDREDS_OF_NS_PER_MS;
  const msNumber = Number(msSinceUnixEpoch);
  if (!Number.isFinite(msNumber) || msNumber < -8.64e15 || msNumber > 8.64e15) {
    return null;
  }
  return new Date(msNumber);
}

export function formatFiletime(filetime: bigint, locale = 'pt-BR'): string {
  const d = filetimeToDate(filetime);
  if (!d) return '—';
  return d.toLocaleString(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}
