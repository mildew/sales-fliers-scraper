"use client";

import { useEffect } from "react";
import { toast } from "@/recipe/lib/toast";

const OFFLINE_TOAST_KEY = "pwa-offline-ready-shown";

export default function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;

    let offlineToastShown = false;
    let updateToastShown = false;
    const hadController = !!navigator.serviceWorker.controller;

    const showOfflineReady = () => {
      if (offlineToastShown || hadController) return;
      offlineToastShown = true;
      try {
        if (window.localStorage.getItem(OFFLINE_TOAST_KEY)) return;
        window.localStorage.setItem(OFFLINE_TOAST_KEY, "1");
      } catch {
        // Storage disabled: still show it for this session.
      }
      toast("Offline ready", {
        description: "Flyers and your shopping list stay available without signal.",
        duration: 3000,
      });
    };

    const showUpdate = () => {
      if (!hadController || updateToastShown) return;
      updateToastShown = true;
      toast("App updated", {
        description: "Reload to get the latest version.",
        action: { label: "Reload", onClick: () => window.location.reload() },
        duration: 10000,
      });
    };

    const register = () => {
      navigator.serviceWorker
        .register("/sw.js")
        .then((registration) => {
          registration.addEventListener("updatefound", () => {
            const worker = registration.installing;
            if (!worker) return;
            worker.addEventListener("statechange", () => {
              if (worker.state === "installed" && navigator.serviceWorker.controller) {
                showUpdate();
              }
            });
          });
          if (registration.waiting && navigator.serviceWorker.controller) {
            showUpdate();
          }
          navigator.serviceWorker.addEventListener("controllerchange", () => {
            if (hadController) showUpdate();
            else showOfflineReady();
          });
          if (!hadController) {
            navigator.serviceWorker.ready.then(showOfflineReady).catch(() => {});
          }
        })
        .catch((error) => {
          console.error("Service worker registration failed:", error);
        });
    };

    if (document.readyState === "complete") {
      register();
      return;
    }
    window.addEventListener("load", register);
    return () => window.removeEventListener("load", register);
  }, []);
  return null;
}
