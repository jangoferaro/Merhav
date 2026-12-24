import { useEffect, useState } from "react";

/**
 * Motion on our marketing pages runs for everyone (the owner's choice: the system "reduce motion"
 * setting is not what bothers our visitors). WCAG 2.2.2 still requires a way to stop it, so a small
 * button turns it off and the choice is remembered (html[data-motion="off"], see index.css).
 */
const KEY = "motion";
export const motionOff = () => typeof document !== "undefined" && document.documentElement.dataset.motion === "off";

export function initMotion() {
  if (localStorage.getItem(KEY) === "off") document.documentElement.dataset.motion = "off";
}

export function useMotion(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => !motionOff());
  useEffect(() => {
    if (on) delete document.documentElement.dataset.motion;
    else document.documentElement.dataset.motion = "off";
  }, [on]);
  // Kept only for who pressed it: a visitor who chose nothing leaves with nothing of ours in the browser.
  return [on, (to) => {
    localStorage.setItem(KEY, to ? "on" : "off");
    setOn(to);
  }];
}
