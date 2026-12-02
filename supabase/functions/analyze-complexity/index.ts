import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { chatWithFeatureAI } from "../_shared/ai-pool.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { code, executionTimeMs, fullExplanation, problemTitle } = await req.json();

    // Full explanation mode - returns detailed markdown
    if (fullExplanation) {
      try {
        const { content } = await chatWithFeatureAI("complexity", {
      req,
          messages: [
            {
              role: "system",
              content: `You are a DSA expert. Provide a comprehensive complexity analysis of the given code. Include:
1. **Time Complexity**: Detailed breakdown of each loop/recursion with Big-O notation
2. **Space Complexity**: Analysis of all data structures and auxiliary space used
3. **Why this complexity**: Step-by-step reasoning
4. **Bottlenecks**: Which part of the code dominates the complexity
5. **Optimization suggestions**: How to reduce time/space complexity with specific code changes
6. **Comparison**: How this approach compares to optimal solutions for this problem type
Format as clean markdown.`,
            },
            {
              role: "user",
              content: `${problemTitle ? `Problem: ${problemTitle}\n\n` : ''}Analyze this Java code in full detail:\n\n\`\`\`java\n${code}\n\`\`\``,
            },
          ],
        });
        return new Response(JSON.stringify({ fullExplanation: content || "Could not generate explanation." }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      } catch (aiErr) {
        console.error("analyze-complexity AI error:", aiErr);
        const msg = aiErr instanceof Error ? aiErr.message : "AI error";
        return new Response(JSON.stringify({ error: msg }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    // Quick analysis mode - returns structured JSON (JSON mode, not tool calling:
    // a forced tool schema made Groq reject answers where betterApproach was null).
    const { content } = await chatWithFeatureAI("complexity", {
      req,
      responseFormat: "json",
      messages: [
        {
          role: "system",
          content:
            "Analyze code complexity concisely. Respond with ONLY one JSON object with these keys: " +
            '"timeComplexity" (string, Big-O e.g. "O(n log n)"), "spaceComplexity" (string, Big-O e.g. "O(n)"), ' +
            '"suggestion" (string, 1-2 sentences), "optimizationPossible" (boolean), ' +
            '"betterApproach" (string; use an empty string "" when the code is already optimal — never null).',
        },
        { role: "user", content: `Analyze this Java code's complexity.${executionTimeMs ? ` Execution took ${executionTimeMs}ms.` : ''}\n\n${code}` },
      ],
    });

    let parsed: any = null;
    if (content) {
      try { parsed = JSON.parse(content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim()); } catch { parsed = null; }
    }

    if (parsed) {
      parsed.betterApproach = typeof parsed.betterApproach === "string" ? parsed.betterApproach : "";
      parsed.optimizationPossible = !!parsed.optimizationPossible && !!parsed.betterApproach;
      return new Response(JSON.stringify(parsed), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ timeComplexity: "Unknown", spaceComplexity: "Unknown", suggestion: "" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
