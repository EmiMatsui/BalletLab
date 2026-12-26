/** Speaks with a voice on this device. Some browser voices send the text to a company. */

function localVoice() {
  return window.speechSynthesis
    .getVoices()
    .find((voice) => voice.localService && voice.lang.toLowerCase().startsWith("en"));
}

export const canSpeak = () => "speechSynthesis" in window;

/** Says it now, instead of anything still being said, so a cue is never late. */
export function say(text: string): boolean {
  if (!canSpeak()) return false;
  stopSpeaking();
  const voice = localVoice();
  if (!voice) return false;
  const words = new SpeechSynthesisUtterance(text);
  words.voice = voice;
  words.lang = voice.lang;
  window.speechSynthesis.speak(words);
  return true;
}

export function stopSpeaking() {
  if (canSpeak()) window.speechSynthesis.cancel();
}
