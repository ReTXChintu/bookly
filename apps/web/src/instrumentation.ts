export async function register() {
  // The audio monitor uses SSH and the file system, which exist only in the Node.js runtime.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startAudioPump } = await import("./lib/audio");
  startAudioPump();
}
