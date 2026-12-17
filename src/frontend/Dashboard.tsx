import { invoke } from "@forge/bridge";
import {
  Box,
  Heading,
  Label,
  LoadingButton,
  Lozenge,
  SectionMessage,
  Stack,
  Text,
  Textfield,
} from "@forge/react";
import React, { useState } from "react";
import type { GapReport, GapSeverity } from "../shared/types";

const SEVERITY_LABEL: Record<GapSeverity, string> = {
  high: "High",
  medium: "Medium",
  low: "Low",
};

const SEVERITY_APPEARANCE: Record<GapSeverity, "removed" | "moved" | "default"> = {
  high: "removed",
  medium: "moved",
  low: "default",
};

export function Dashboard(): React.JSX.Element {
  const [projectKey, setProjectKey] = useState("");
  const [spaceKey, setSpaceKey] = useState("");
  const [report, setReport] = useState<GapReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function runAnalysis(): Promise<void> {
    setLoading(true);
    setError(null);
    try {
      const result = (await invoke("getGapReport", {
        projectKey: projectKey.trim(),
        spaceKey: spaceKey.trim() === "" ? undefined : spaceKey.trim(),
      })) as GapReport;
      setReport(result);
    } catch (err) {
      setReport(null);
      setError(err instanceof Error ? err.message : "The analysis failed to run.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Heading size="xlarge">MedTrace</Heading>
        <Text>Traceability gaps between Jira requirements and Confluence documentation.</Text>
      </Stack>
      <Stack space="space.200">
        <Box>
          <Label labelFor="project-key">Jira project key</Label>
          <Textfield id="project-key" value={projectKey} onChange={(e) => setProjectKey(e.target.value)} placeholder="MED" />
        </Box>
        <Box>
          <Label labelFor="space-key">Confluence space key (optional)</Label>
          <Textfield id="space-key" value={spaceKey} onChange={(e) => setSpaceKey(e.target.value)} placeholder="DOCS" />
        </Box>
        <LoadingButton appearance="primary" isLoading={loading} isDisabled={projectKey.trim() === ""} onClick={() => void runAnalysis()}>
          Run analysis
        </LoadingButton>
      </Stack>
      {error !== null && (
        <SectionMessage appearance="error" title="Analysis failed">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {report !== null && (
        <Stack space="space.200">
          <Heading size="large">Traceability score: {report.score}</Heading>
          <Text>
            {report.requirementCount} requirements, {report.pageCount} pages, {report.gaps.length} gaps.
          </Text>
          {report.gaps.length === 0 ? (
            <SectionMessage appearance="success" title="No gaps found">
              <Text>Every requirement traces to documentation.</Text>
            </SectionMessage>
          ) : (
            report.gaps.map((gap) => (
              <Box key={gap.id}>
                <Stack space="space.050">
                  <Lozenge appearance={SEVERITY_APPEARANCE[gap.severity]}>{SEVERITY_LABEL[gap.severity]}</Lozenge>
                  <Text>{gap.message}</Text>
                  <Text>{gap.evidence}</Text>
                </Stack>
              </Box>
            ))
          )}
        </Stack>
      )}
    </Stack>
  );
}
