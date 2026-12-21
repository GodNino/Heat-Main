import type { NextConfig } from "next";

// Security headers on every page and API answer.
// - Another site can't show HEAT inside a frame (stops click-tricks on our buttons).
// - The browser must trust the file type we send (no guessing a file is a script).
// - Links to other sites don't carry the full HEAT address.
// - Only HEAT itself may ask for the microphone and camera (voice notes and photos in chat).
// - No plugins and no changing the page's base address.
// A strict rule for which scripts may run needs a per-request code (nonce) and is a follow-up.
const securityHeaders = [
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()" },
  { key: "Content-Security-Policy", value: "object-src 'none'; base-uri 'self'; frame-ancestors 'self'" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
