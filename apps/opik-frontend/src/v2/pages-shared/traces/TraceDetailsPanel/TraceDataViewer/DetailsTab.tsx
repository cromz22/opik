import React, { useState } from "react";
import { Span, Trace, SPAN_TYPE } from "@/types/traces";
import { useUnifiedMedia } from "@/hooks/useUnifiedMedia";
import { MediaProvider } from "@/shared/PrettyLLMMessage/llmMessages";
import CollapsibleSection from "@/v2/pages-shared/traces/TraceDetailsPanel/CollapsibleSection";
import { supportsInkling } from "@/shared/SyntaxHighlighter/tokenColors/tokenizer";
import CodeBlock from "./CodeBlock";
import AttachmentsList from "./AttachmentsList";
import EventsList from "./EventsList";
import Loader from "@/shared/Loader/Loader";

type DetailsTabProps = {
  data: Trace | Span;
  isLoading: boolean;
  search?: string;
};

const DetailsTab: React.FunctionComponent<DetailsTabProps> = ({
  data,
  isLoading,
  search,
}) => {
  const { media, transformedInput, transformedOutput } = useUnifiedMedia(data);

  const [colorTokens, setColorTokens] = useState(false);
  const modelCall = "type" in data && data.type === SPAN_TYPE.llm;
  const supported = modelCall && supportsInkling(data.model);

  const hasMetadata = Boolean(data.metadata);
  const hasTokenUsage = Boolean(data.usage);

  return (
    <MediaProvider media={media}>
      <div className="flex flex-col gap-2">
        {modelCall && (
          <label className="comet-body-xs flex items-center gap-2">
            <input
              type="checkbox"
              checked={colorTokens && supported}
              disabled={!supported}
              onChange={(event) => setColorTokens(event.target.checked)}
            />
            Color tokens
            {!supported && (
              <span>
                Tokenizer unavailable for {data.model || "this model"}.
              </span>
            )}
          </label>
        )}
        <AttachmentsList media={media} />
        {isLoading ? (
          <CollapsibleSection title="Input" disabled bodyClassName="p-2">
            <Loader />
          </CollapsibleSection>
        ) : (
          <CodeBlock
            title="Input"
            colorTokens={colorTokens && supported}
            data={transformedInput}
            prettifyConfig={{ fieldType: "input" }}
            preserveKey="syntax-highlighter-trace-sidebar-input"
            search={search}
            withSearch
            quickFilterSection="input"
          />
        )}
        {isLoading ? (
          <CollapsibleSection title="Output" disabled bodyClassName="p-2">
            <Loader />
          </CollapsibleSection>
        ) : (
          <CodeBlock
            title="Output"
            colorTokens={colorTokens && supported}
            data={transformedOutput}
            prettifyConfig={{ fieldType: "output" }}
            preserveKey="syntax-highlighter-trace-sidebar-output"
            search={search}
            withSearch
            quickFilterSection="output"
          />
        )}
        <EventsList data={data} isLoading={isLoading} search={search} />
        {hasMetadata && (
          <CodeBlock
            title="Metadata"
            withSearch
            data={data.metadata}
            search={search}
            quickFilterSection="metadata"
          />
        )}
        {hasTokenUsage && (
          <CodeBlock
            title="Token usage"
            data={data.usage as object}
            withSearch
            search={search}
          />
        )}
      </div>
    </MediaProvider>
  );
};

export default DetailsTab;
