"use client";
import { useEffect, useState } from "react";
import { useApp } from "./app-context";
import { useAutosave } from "./data";
import type { Org, Row } from "./types";

export function useOrgEditor() {
  const { org, refreshOrg } = useApp();
  const [local, setLocal] = useState<Org | null>(org);
  useEffect(() => { if (org && (!local || local.id !== org.id)) setLocal(org); }, [org, local]);
  const { update, state, flush } = useAutosave("organizations", local, setLocal as (r: Row) => void, { onSaved: () => { refreshOrg(); } });
  return { org: local, update: update as (p: Partial<Org>) => void, state, flush };
}
