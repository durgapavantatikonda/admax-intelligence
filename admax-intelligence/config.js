/*
 * Site settings. No secret keys belong in this file: it is public.
 * CHAT_ENDPOINT is the URL of the Ria proxy (worker/ria-proxy.js), which holds the Gemini and Groq keys.
 * Leave it empty and Ria shows a "not connected" message.
 */
window.ADMAX_CONFIG = {
  CHAT_ENDPOINT: "",
  NEWS_URL: "data/news.json",
  TRENDS_URL: "data/trends.json"
};
