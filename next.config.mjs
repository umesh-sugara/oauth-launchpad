/** @type {import('next').NextConfig} */
const nextConfig = {
  // Curated guides are read from data/guides at request/build time.
  outputFileTracingIncludes: { "/**": ["./data/guides/**"] },
};
export default nextConfig;
