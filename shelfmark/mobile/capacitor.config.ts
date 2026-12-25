const config = {
  appId: "com.cypressbound.app",
  appName: "CypressBound",
  webDir: "www",
  server: {
    url: process.env.CYPRESSBOUND_APP_URL || "https://cypressbound.apps.grok.bot",
    cleartext: false,
  },
  ios: {
    contentInset: "automatic",
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
