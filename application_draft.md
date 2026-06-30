# Nitro Accelerator Application Draft: x402s

## Company Information
**Company / Project name:** x402s
**One-line description:** State channel protocol for agents and APIs.
**What are you building?**
x402s is a state channel payment protocol designed for the machine-to-machine economy. We are building the infrastructure that allows autonomous AI agents to seamlessly pay for API calls and digital resources without sending a blockchain transaction every time. When an agent requests a paid API endpoint, the API returns an HTTP 402 with off-chain payment offers. The agent can use an off-chain payment hub, sign balance updates, and receive instant tickets to retry the request. All of this happens off-chain in milliseconds, enabling genuine micro-transactions and stream payments for agentic workflows with on-chain settlement happening only when opening or closing channels.

## Problem
**What problem are you solving, and why does it matter?**
As AI agents and autonomous bots become more prevalent, they need to consume varied APIs, digital services, and resources programmatically. Traditional payment rails and standard on-chain transactions are too slow and expensive to accommodate high-frequency, low-value (micro-transaction) machine-to-machine payments. Without a scalable, low-latency micro-payment system, developers cannot easily monetize endpoints for AI consumption, bottlenecking the growth of the agent economy.

**Who are your closest comparables and what do you understand that they don't?**
Comparables include traditional web payment gateways (Stripe, etc.) and pure on-chain crypto wallets (which suffer from gas fees and latency). Some crypto protocols attempt streaming payments, but often lack seamless integration with standard HTTP layers. We understand that the easiest way to bridge the M2M economy is by natively hooking into the standard `HTTP 402 Payment Required` protocol layer using stateless off-chain verification (hubs/tickets) that can process transactions in milliseconds without direct peer-to-peer setup overhead for every API.

## Solution
**How far along is your product?**
MVP / demo exists (we have functional CLI agents, hubs, streaming demos like pay-per-second music APIs, and a browser-based single-file wallet).

**Product Link:** 
GitHub: https://github.com/Keychain-Inc/x402s

