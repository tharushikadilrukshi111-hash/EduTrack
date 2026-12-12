import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import * as SecureStore from "expo-secure-store";
import { createI18n, DEFAULT_LANGUAGE, isSupportedLanguage } from "../localization/i18n";

export const LANGUAGE_STORAGE_KEY = "edutrack_language";
export const LANGUAGE_ONBOARDING_KEY = "edutrack_language_onboarding";
const LanguageContext = createContext(null);

export function LanguageProvider({ children }) {
  const [language, updateLanguage] = useState(DEFAULT_LANGUAGE);
  const [onboardingStatus, setOnboardingStatus] = useState("loading");
  const [savedLanguage, setSavedLanguage] = useState(null);
  const selectionVersion = useRef(0);
  const writeQueue = useRef(Promise.resolve());
  const restoreVersion = useRef(0);
  const completing = useRef(false);

  const readPreferences = useCallback(() => {
    const request = ++restoreVersion.current;
    const selection = selectionVersion.current;
    return Promise.resolve()
      .then(() => Promise.all([
        SecureStore.getItemAsync(LANGUAGE_STORAGE_KEY),
        SecureStore.getItemAsync(LANGUAGE_ONBOARDING_KEY),
      ]))
      .then(([saved, completed]) => {
        if (request !== restoreVersion.current) return;
        if (selection === selectionVersion.current && isSupportedLanguage(saved)) {
          updateLanguage(saved);
          setSavedLanguage(saved);
        }
        setOnboardingStatus(completed === "true" ? "complete" : "required");
      }, () => {
        if (request === restoreVersion.current) setOnboardingStatus("error");
      });
  }, []);

  useEffect(() => {
    readPreferences();
    return () => { restoreVersion.current += 1; };
  }, [readPreferences]);

  const restorePreferences = useCallback(() => {
    setOnboardingStatus("loading");
    return readPreferences();
  }, [readPreferences]);

  // Returns Promise<boolean>: false for unsupported codes or failed persistence.
  // A supported selection updates the UI immediately, even when saving fails.
  const setLanguage = useCallback((nextLanguage) => {
    if (!isSupportedLanguage(nextLanguage)) return Promise.resolve(false);
    selectionVersion.current += 1;
    updateLanguage(nextLanguage);
    // Serialize writes so rapid selections cannot persist out of order.
    const write = writeQueue.current.then(async () => {
      try {
        await SecureStore.setItemAsync(LANGUAGE_STORAGE_KEY, nextLanguage);
        return true;
      } catch {
        return false;
      }
    });
    writeQueue.current = write;
    return write;
  }, []);

  const completeOnboarding = useCallback(async (choice) => {
    if (onboardingStatus !== "required" || completing.current || !isSupportedLanguage(choice)) return false;
    completing.current = true;
    try {
      if (!(await setLanguage(choice))) return false;
      await SecureStore.setItemAsync(LANGUAGE_ONBOARDING_KEY, "true");
      setOnboardingStatus("complete");
      return true;
    } catch {
      return false;
    } finally {
      completing.current = false;
    }
  }, [onboardingStatus, setLanguage]);

  const translator = useMemo(() => createI18n(language), [language]);
  const t = useCallback((key, params = {}) => (
    translator.t(key, { ...params, locale: language })
  ), [translator, language]);
  const value = useMemo(() => ({
    language, setLanguage, t, onboardingStatus, savedLanguage, restorePreferences, completeOnboarding,
  }), [language, setLanguage, t, onboardingStatus, savedLanguage, restorePreferences, completeOnboarding]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const value = useContext(LanguageContext);
  if (!value) throw new Error("useLanguage must be used within LanguageProvider");
  return value;
}
