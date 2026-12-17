/** Shared PostCSS config: apps re-export this so Tailwind runs once per app. */
const config = {
	plugins: { "@tailwindcss/postcss": {} },
};

export default config;
