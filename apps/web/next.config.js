/** @type {import('next').NextConfig} */
const nextConfig = {
	// Static HTML only: the app is hosted on Cloudflare Pages with no Node server.
	output: "export",
	// `/watch` is emitted as `watch.html`; Cloudflare Pages serves it at `/watch`.
	trailingSlash: false,
	// The image optimizer needs a server, which a static export does not have.
	images: { unoptimized: true },
	// Workspace packages ship TypeScript source, so Next.js compiles them.
	transpilePackages: ["@bbdmux/shared", "@bbdmux/ui"],
};

export default nextConfig;
