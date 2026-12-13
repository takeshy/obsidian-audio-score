export async function matchesSha256(bytes: ArrayBuffer, expected: string) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("") === expected;
}
