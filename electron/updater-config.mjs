// No update provider is trusted for the JC development series.
export function resolveUpdaterConfig({ channel, version }) {
  return {
    status: "unconfigured",
    managed: true,
    channel,
    version,
    error: "Liney JC updates are disabled. Install reviewed builds manually.",
  };
}
