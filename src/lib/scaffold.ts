// Pure generator for the per-project assistant configuration files.
//
// The original implementation embedded the *real* API key into .cursorrules,
// .aider.conf.yml and .env.normahub.example, contradicting the README promise
// that the key never leaves SecretStorage and risking a committed secret.
// This builder always writes a placeholder; the user pastes the key manually.

import { DEFAULT_BASE_URL, DEFAULT_FAST_MODEL, DEFAULT_MODEL } from './config';

export const API_KEY_PLACEHOLDER = 'nr_hub_YOUR_API_KEY';

export interface ScaffoldInput {
    baseUrl?: string;
    model?: string;
    fastModel?: string;
    keyPlaceholder?: string;
}

export interface ScaffoldFile {
    /** Path relative to the workspace root. */
    path: string;
    content: string;
    /** True when the file is an example template that must not be committed with a real key. */
    isExample: boolean;
}

export function buildProjectFiles(input: ScaffoldInput): ScaffoldFile[] {
    const baseUrl = (input.baseUrl || '').trim() || DEFAULT_BASE_URL;
    const model = (input.model || '').trim() || DEFAULT_MODEL;
    const fastModel = (input.fastModel || '').trim() || DEFAULT_FAST_MODEL;
    const key = input.keyPlaceholder || API_KEY_PLACEHOLDER;

    const files: ScaffoldFile[] = [];

    files.push({
        path: '.cursorrules',
        isExample: false,
        content: `# NormaHub AI Gateway Configuration
# Direct connection in CIS/Russia without VPN

OPENAI_BASE_URL="${baseUrl}"
OPENAI_API_KEY="${key}"

[Preferences]
preferred_coding_model = "${model}"
fast_autocomplete_model = "${fastModel}"
`
    });

    files.push({
        path: '.cursor/rules/normahub.mdc',
        isExample: false,
        content: `---
description: NormaHub direct gateway routing
globs: *
---

Always use standard OpenAI-compatible endpoints with Base URL: ${baseUrl}
Preferred models:
- Primary: ${model}
- Fast Autocomplete: ${fastModel}
`
    });

    files.push({
        path: '.aider.conf.yml',
        isExample: false,
        content: `openai-api-base: ${baseUrl}
openai-api-key: ${key}
model: openai/${model}
editor-model: openai/${fastModel}
stream: true
cache-prompts: true
`
    });

    files.push({
        path: '.windsurfrules',
        isExample: false,
        content: `# NormaHub AI Configuration for Windsurf Cascade
Base URL: ${baseUrl}
Model: ${model}
Fast Model: ${fastModel}
`
    });

    files.push({
        path: '.clinerules',
        isExample: false,
        content: `# Cline Rules
Provider: OpenAI-compatible
Base URL: ${baseUrl}
Model: ${model}
`
    });

    const clineModes = {
        customModes: [
            {
                slug: 'normahub-architect',
                name: 'NormaHub Architect',
                roleDefinition: `Senior Architect powered by ${model} via ${baseUrl}`,
                groups: ['read', 'edit', 'command']
            }
        ]
    };
    files.push({
        path: 'cline_custom_modes.json',
        isExample: false,
        content: `${JSON.stringify(clineModes, null, 2)}\n`
    });

    files.push({
        path: '.env.normahub.example',
        isExample: true,
        content: `# Прямой доступ к флагманским моделям без VPN: https://normahub.cc
OPENAI_BASE_URL="${baseUrl}"
OPENAI_API_KEY="${key}"
DEFAULT_MODEL="${model}"
FAST_MODEL="${fastModel}"
`
    });

    return files;
}
