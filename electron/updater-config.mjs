// Fail closed until the managed Preview launcher and bundled keys are verified.
export function resolveUpdaterConfig({ channel, version }) {
  return {
    status: "unconfigured",
    managed: true,
    channel,
    version,
    error: "Liney JC updates are disabled. Install reviewed builds manually.",
  };
}
