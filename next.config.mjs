/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,

  // Serve the existing FAQ links from a static page before the home route matches.
  async rewrites() {
    return {
      beforeFiles: [{
        source: '/',
        has: [{ type: 'query', key: 'tab', value: 'faq' }],
        destination: '/faq',
      }],
    }
  },

  env: {
    // Deployment supplies the Git SHA only while building the artifact.
    DASHBOARD_BUILD_VERSION: /^[0-9a-f]{40}$/.test(process.env.BUILD_TIME ?? '')
      ? process.env.BUILD_TIME
      : '',
  },

  // Production alternates between two build directories so PM2 can keep the
  // previous server alive while the replacement worker starts. Local builds
  // continue to use Next.js's default `.next` directory.
  distDir: process.env.NEXT_DIST_DIR || '.next',

  // Enable compression
  compress: true,

};

export default nextConfig;
