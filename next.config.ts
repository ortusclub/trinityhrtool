import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The payroll app's files are read from disk by its route handler, so
  // they have to ship with that function.
  outputFileTracingIncludes: {
    "/payroll-app/[...path]": ["./src/payroll-app/**/*"],
  },
  // Performance admin moved from its own sidebar item into a tab.
  async redirects() {
    return [
      { source: "/admin/performance", destination: "/performance/manage", permanent: true },
      { source: "/admin/performance/:path*", destination: "/performance/manage/:path*", permanent: true },
      // Peer feedback HR queue moved into Performance → Manage.
      { source: "/performance/feedback/review", destination: "/performance/manage/feedback", permanent: true },
    ];
  },
};

export default nextConfig;
