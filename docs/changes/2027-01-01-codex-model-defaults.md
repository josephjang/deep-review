# Change Proposal: Update the default Codex models

## Summary

Use GPT-6.3 Astra for the strong tier and GPT-6.2 Sol for the fast tier.

## Problem

The Codex policy still selects GPT-6 Astra and GPT-6.1 Sol. Operators must override both settings to use the newer versions.

## Goals

Let new reviews use the newer versions with the existing role assignments.

## Non-Goals

### NG1: Keep the existing effort and budgets

Changing these settings would make it harder to isolate the effect of the model update. Claude keeps its existing defaults.

## Requirements

### R1: Use the same defaults in reviews and configuration examples

The engine and the operator template must read both names from `roles/policy.json`. Explicit model settings still take precedence.

### R2: Preserve recorded choices

A resumed review must keep the models it recorded at the start.

## Product and technical decisions

### PD1: Keep each tier in its current model family

On 2027-01-01 we chose `gpt-6.3-astra` and `gpt-6.2-sol` from the Codex catalog. Both support the medium and high effort levels the roles use. Pinning versions lets operators tell when a default changes.

## Against the vision note

### V1: Record before action

Principle 2 of the [vision](../2026-12-23-vision.md) applies. The engine continues to record resolved model names before launching workers.

### V2: A real run is the gate

Principle 12 requires a real review. Check that workers from both tiers finish with the expected models.

## Risks

### RK1: Model access varies by account

Operators who lack access can set `--strong-model` and `--fast-model` to available versions. The catalog alone cannot establish review quality or cost.

## Verification

Check both tier assignments and the generated operator template. Rebuild and verify both plugins.
