/**
 * Support Ticket Triage System using Agentiny & Claude AI
 * =========================================================
 *
 * This module demonstrates an autonomous support ticket management system
 * for small to medium-sized businesses. It uses:
 *
 * - **Agentiny Framework**: A trigger-condition-action system that monitors
 *   application state and automatically executes workflows when conditions change.
 *
 * - **Claude AI (Haiku)**: Fast and cost-effective AI model for intelligent
 *   ticket classification using natural language understanding.
 *
 * **How It Works:**
 * 1. Tickets arrive in the system with basic info (subject, description, customer)
 * 2. Agent automatically classifies each ticket (priority + category)
 * 3. Classified tickets are routed to appropriate departments
 * 4. Urgent tickets get auto-assigned to senior support
 * 5. High-priority tickets trigger notifications to team leads
 *
 * **To use this in production:**
 * - Replace console logging with database inserts
 * - Add email/Slack notifications instead of console alerts
 * - Connect to your real support system API
 * - Monitor token usage for cost management
 */

import { Agent } from "@agentiny/core";
import { createAnthropicAction } from "@agentiny/anthropic";
import dotenv from "dotenv";
import {
  Ticket,
  TicketState,
  TicketClassification,
  Department,
} from "./types.js";

// Load environment variables from .env file
// REQUIRED: Set ANTHROPIC_API_KEY in your .env file
dotenv.config();

/**
 * Department routing configuration
 *
 * Maps ticket categories to responsible departments.
 * Customize this to match your organization structure.
 *
 * Example customizations:
 * - Add new departments: "partners": "partner-success"
 * - Route differently: "bug": "qa-team" instead of "engineering"
 * - Add escalation: "feature": "product-manager"
 */
const DEPARTMENT_ROUTING: Record<string, Department> = {
  bug: "engineering", // Technical issues go to engineering
  feature: "product", // Feature requests go to product team
  question: "support", // User questions handled by support
  billing: "billing", // Payment issues go to billing
  other: "support", // Default to support for uncategorized
};

/**
 * Ticket Classification Action (Using Claude AI)
 * ===============================================
 *
 * This is the core AI action that analyzes support tickets and automatically
 * classifies them by:
 * - Priority Level: How urgent is this issue?
 * - Category: What type of issue is this?
 *
 * **Why This Matters:**
 * Manual triage is slow and error-prone. This AI action ensures consistent,
 * intelligent classification without human intervention. It understands context
 * and applies business logic (e.g., "1 user = normal, 500 users = high priority")
 *
 * **Implementation Details:**
 * - Uses Claude Haiku model (fast, cheap, accurate for classification)
 * - Provides clear classification criteria in the prompt
 * - Requests structured JSON response for reliable parsing
 * - Includes error handling for malformed AI responses
 *
 * **How It's Triggered:**
 * This action runs when any ticket has status="new" (defined in the agent triggers below)
 */
const classifyTicketAction = createAnthropicAction<TicketState>(
  {
    model: "claude-haiku-4-5", // Fast, cost-effective model
    apiKey: process.env.ANTHROPIC_API_KEY!,
  },
  {
    /**
     * Generate the prompt for Claude
     * Extracts the newest unclassified ticket and asks Claude to analyze it
     */
    prompt: (state: TicketState) => {
      // Find the first ticket that hasn't been classified yet
      // NOTE: We only process one ticket at a time to keep API calls sequential
      const ticket = state.tickets.find((t) => t.status === "new");
      if (!ticket) return ""; // No new tickets to process

      console.log(`\n🔍 Analyzing ticket #${ticket.id}...`);

      // Craft a clear, instructive prompt that tells Claude exactly what to do
      // The prompt includes examples of how to classify tickets based on business logic
      return `Analyze this support ticket and classify it.

Ticket Subject: ${ticket.subject}
Ticket Description: ${ticket.description}
Customer: ${ticket.customerName}

Classify this ticket with:
1. Priority (urgent/high/normal/low)
   - urgent: System down, data loss, security issue
   - high: Major feature broken, multiple users affected
   - normal: Single user issue, feature request
   - low: General questions, minor issues

2. Category (bug/feature/question/billing/other)
   - bug: Something is broken or not working
   - feature: Request for new functionality
   - question: How-to or general inquiry
   - billing: Payment, subscription, invoice issues
   - other: Anything else

Respond ONLY with valid JSON in this exact format:
{
  "priority": "urgent|high|normal|low",
  "category": "bug|feature|question|billing|other",
  "reasoning": "brief explanation"
}`;
    },

    /**
     * Handle Claude's response
     * Parses the JSON response and updates ticket state
     *
     * This callback is critical: it's where the AI's output becomes action
     * in our system. The Agent framework automatically awaits this to complete
     * before moving to the next trigger.
     */
    onResponse: (response: string, state: TicketState) => {
      // Find the same ticket we analyzed (should still be "new")
      const ticket = state.tickets.find((t) => t.status === "new");
      if (!ticket) return; // Shouldn't happen, but safety check

      try {
        console.log(`\n📦 Received response for ticket #${ticket.id}`);

        // Claude's response might include markdown or extra text, so extract just the JSON
        // This regex finds the first { and matches the balanced closing }
        const jsonMatch = response.match(/\{[\s\S]*\}/);
        const jsonString = jsonMatch ? jsonMatch[0] : response;

        // Parse the JSON response from Claude
        const classification: TicketClassification = JSON.parse(jsonString);

        // Update the ticket with AI-determined classification
        // This state change will trigger the next agent actions (routing, assignment, etc)
        ticket.priority = classification.priority;
        ticket.category = classification.category;
        ticket.status = "classified"; // Move to next stage of workflow

        // Log the result for visibility (in production, this would be database insert)
        console.log(`\n✅ Ticket #${ticket.id} classified:`);
        console.log(`   Priority: ${classification.priority}`);
        console.log(`   Category: ${classification.category}`);
        console.log(`   Reason: ${classification.reasoning}`);
      } catch (error) {
        // If Claude's response doesn't parse, log it clearly so you can debug
        console.error(
          `❌ Failed to parse AI classification for ticket #${ticket.id}:`,
          error,
        );
        // In production: Send alert to admin, retry with different prompt, etc.
      }
    },
  },
);

/**
 * Department Routing Action
 * ==========================
 *
 * After a ticket is classified, this action assigns it to the right department
 * based on its category (bug → engineering, feature → product, etc.)
 *
 * This ensures tickets reach the right team without manual intervention.
 * Triggered when status="classified" (after AI classification completes)
 */
const routeTicketAction = (state: TicketState) => {
  // Find the first classified ticket that hasn't been routed yet
  const ticket = state.tickets.find((t) => t.status === "classified");
  if (!ticket || !ticket.category) return; // No ticket to route, or missing category

  // Look up which department should handle this category
  // (This mapping is customizable in DEPARTMENT_ROUTING above)
  ticket.department = DEPARTMENT_ROUTING[ticket.category];
  ticket.status = "routed"; // Move to next stage

  // In production, this is where you'd:
  // - Create a task in your project management tool
  // - Add ticket to team's queue
  // - Send to department-specific system
  console.log(`\n📮 Ticket #${ticket.id} routed to ${ticket.department}`);
};

/**
 * Urgent Ticket Auto-Assignment Action
 * ======================================
 *
 * Critical tickets need immediate attention. This action ensures urgent
 * tickets (system down, data loss, security issues) are immediately
 * assigned to your most experienced support staff.
 *
 * This is a business-critical automation:
 * - Reduces response time to critical issues
 * - Ensures proper expertise is applied
 * - No manual handoff needed
 *
 * Triggered when status="routed" AND priority="urgent"
 */
const autoAssignUrgentAction = (state: TicketState) => {
  // Find an urgent ticket that's been routed but not yet assigned
  const ticket = state.tickets.find(
    (t) => t.status === "routed" && t.priority === "urgent",
  );
  if (!ticket) return; // No urgent unassigned tickets

  // Assign to senior support (replace with your actual escalation email/team)
  ticket.assignedTo = "senior-support@company.com";
  ticket.status = "assigned";

  // Real-world implementation:
  // - Create PagerDuty incident
  // - Page on-call engineer
  // - Create emergency Jira ticket
  // - Send emergency Slack message
  console.log(
    `\n🚨 URGENT: Ticket #${ticket.id} auto-assigned to senior support`,
  );
  console.log(`   Subject: ${ticket.subject}`);
};

/**
 * High Priority Notification Action
 * ==================================
 *
 * High-priority tickets (but not emergencies) should be flagged to managers
 * so they can monitor progress. This action sends alerts for visibility.
 *
 * Example high-priority cases:
 * - Enterprise customer with many users affected
 * - Major feature request with business deadline
 * - VIP customer issue
 *
 * Triggered when status="routed" AND priority="high"
 */
const notifyHighPriorityAction = (state: TicketState) => {
  // Find a high-priority ticket that's been routed
  const ticket = state.tickets.find(
    (t) => t.status === "routed" && t.priority === "high",
  );
  if (!ticket) return; // No high-priority unnotified tickets

  // Real-world implementation:
  // - Send Slack message to team lead
  // - Email department manager
  // - Create dashboard notification
  // - Trigger escalation workflow
  console.log(`\n📧 High priority alert sent to ${ticket.department} team`);
  console.log(`   Ticket #${ticket.id}: ${ticket.subject}`);
};

/**
 * Create and Configure the Ticket Triage Agent
 * =============================================
 *
 * This function sets up the Agentiny Agent with:
 * - Initial state (empty ticket queue)
 * - Error handling
 * - Four workflow triggers (see below)
 *
 * The Agent continuously monitors state changes and automatically executes
 * actions whenever trigger conditions become true. This creates an autonomous
 * workflow without manual intervention.
 *
 * **Workflow Stages:**
 * new → classified → routed → assigned (for urgent) or notified (for high)
 *
 * Think of it like a state machine: each action moves tickets through stages,
 * and new triggers fire based on the new state.
 */
export function createTicketTriageAgent() {
  // Initialize the agent with empty state and error handler
  const agent = new Agent<TicketState>({
    initialState: {
      tickets: [], // All tickets in the system
      lastTicketId: 0, // Counter for generating ticket IDs
    },
    // Error handler ensures agent problems don't go unnoticed
    onError: (error: Error) => {
      console.error("❌ Agent error:", error.message);
      console.error(error);
      // In production: Send to error tracking (Sentry, DataDog, etc.)
    },
  });

  /**
   * TRIGGER 1: Classify New Tickets
   * ================================
   * Condition: Any ticket with status="new" exists
   * Action: Run AI classification via Claude
   * Repeats: Yes - continuously checks for new unclassified tickets
   *
   * This is the entry point. Every ticket must be classified before routing.
   * If a new ticket arrives, this fires immediately (within 10ms polling cycle).
   */
  agent.when(
    (state) => state.tickets.some((t) => t.status === "new"),
    [classifyTicketAction],
  );

  /**
   * TRIGGER 2: Route Classified Tickets
   * ====================================
   * Condition: Any ticket with status="classified" exists
   * Action: Assign to appropriate department
   * Repeats: Yes - continuously checks for unrouted classified tickets
   *
   * This fires right after classification completes. Routes tickets to
   * departments based on their category (bug→engineering, feature→product, etc)
   */
  agent.when(
    (state) => state.tickets.some((t) => t.status === "classified"),
    [routeTicketAction],
  );

  /**
   * TRIGGER 3: Auto-Assign Urgent Tickets
   * ======================================
   * Condition: Any ticket with status="routed" AND priority="urgent"
   * Action: Auto-assign to senior support & escalate
   * Repeats: Yes - continuously checks for unassigned urgent tickets
   *
   * Critical business logic: Urgent issues (system down, data loss, security)
   * get routed to your best people immediately. No queue, no delay.
   */
  agent.when(
    (state) =>
      state.tickets.some(
        (t) => t.status === "routed" && t.priority === "urgent",
      ),
    [autoAssignUrgentAction],
  );

  /**
   * TRIGGER 4: Notify Managers of High Priority
   * ============================================
   * Condition: Any ticket with status="routed" AND priority="high"
   * Action: Send alert to department managers
   * Repeats: Yes - continuously checks for unnotified high-priority tickets
   *
   * Enterprise customers and major issues need visibility at management level.
   * This trigger ensures team leads are immediately informed of high-impact items.
   */
  agent.when(
    (state) =>
      state.tickets.some((t) => t.status === "routed" && t.priority === "high"),
    [notifyHighPriorityAction],
  );

  return agent;
}

/**
 * Create Ticket Helper Function
 * =============================
 *
 * Adds a new ticket to the system, which automatically triggers the
 * classification workflow. This is the main entry point for incoming tickets.
 *
 * In production, this would be called by:
 * - Email→API integration
 * - Support form submissions
 * - Chat widget integration
 * - Help desk API calls
 *
 * @param agent - The Agentiny agent instance managing tickets
 * @param ticketData - Ticket details from the customer (subject, description, etc.)
 */
export function createTicket(
  agent: Agent<TicketState>,
  ticketData: Omit<Ticket, "id" | "createdAt" | "status">,
): void {
  // Get the current agent state
  const state = agent.getState();

  // Create a new ticket with:
  // - Auto-generated ID (TKT-1, TKT-2, etc.)
  // - Current timestamp
  // - Status="new" to trigger classification
  const newTicket: Ticket = {
    ...ticketData,
    id: `TKT-${++state.lastTicketId}`, // Increment counter, generate ID
    createdAt: new Date(),
    status: "new", // "new" status triggers Trigger 1 (classification)
  };

  console.log(`\n📥 New ticket received: #${newTicket.id}`);
  console.log(`   From: ${newTicket.customerName}`);
  console.log(`   Subject: ${newTicket.subject}`);

  // Push the new ticket to the queue and update agent state
  // Updating state triggers all agent.when() conditions to be re-evaluated
  state.tickets.push(newTicket);
  agent.setState(state); // This fires the triggers!
}

/**
 * Main Entry Point for the Application
 * ====================================
 *
 * This demo function:
 * 1. Creates and starts the agent
 * 2. Simulates incoming tickets (in production, these come from customers)
 * 3. Waits for all processing to complete
 * 4. Prints final results
 *
 * **Key Point:** agent.settle() is critical - it waits for all async AI
 * API calls to complete before showing results. Without it, we'd print
 * results before tickets are classified.
 */
async function main() {
  console.log("🤖 Starting Support Ticket Triage Agent...\n");

  // Create the agent with all triggers configured
  const agent = createTicketTriageAgent();

  // Start the agent's internal execution loop
  // This makes the agent actively monitor state changes
  await agent.start();

  console.log("✅ Agent is running and monitoring for new tickets\n");
  console.log("═".repeat(60));

  // Simulate customer tickets arriving at different times
  // (In production, these come from email, support forms, chat, etc.)
  await simulateTickets(agent);

  // IMPORTANT: Wait for all async operations to complete
  // This includes:
  // - Claude API calls (classification)
  // - All triggered actions
  // - State updates cascading through triggers
  // Without this, we'd print results before processing is done!
  console.log("\n⏳ Waiting for all tickets to be processed...");
  try {
    await agent.settle(); // Default: wait up to 10 seconds
    console.log("✅ All processing complete!");
  } catch (error) {
    console.warn("⚠️  Settle timeout or error:", error);
    // In production: log to error tracking system
  }

  // Display final results
  console.log("\n" + "═".repeat(60));
  console.log("\n📊 Final Ticket Status:\n");
  const finalState = agent.getState();
  finalState.tickets.forEach((ticket) => {
    console.log(`Ticket #${ticket.id}:`);
    console.log(`  Subject: ${ticket.subject}`);
    console.log(`  Priority: ${ticket.priority || "N/A"}`);
    console.log(`  Category: ${ticket.category || "N/A"}`);
    console.log(`  Department: ${ticket.department || "N/A"}`);
    console.log(`  Status: ${ticket.status}`);
    if (ticket.assignedTo) {
      console.log(`  Assigned to: ${ticket.assignedTo}`);
    }
    console.log("");
  });

  // Gracefully shut down the agent
  await agent.stop();
  console.log("👋 Agent stopped");
}

/**
 * Simulate Various Support Tickets Coming In
 * ============================================
 *
 * This demo creates 4 sample tickets that represent different scenarios:
 * - Critical bug (production down)
 * - Feature request (enterprise customer)
 * - User question (support burden)
 * - Billing issue (financial impact)
 *
 * Each ticket is created with a 3-second delay to simulate real-world
 * arrivals. In production, tickets arrive continuously.
 *
 * **Try modifying these to test:**
 * - Add more tickets
 * - Change customer names
 * - Create new types of issues
 * - Test edge cases
 */
async function simulateTickets(agent: Agent<TicketState>) {
  // Scenario 1: URGENT - Production database crash
  // This should be classified as urgent + bug, routed to engineering,
  // and auto-assigned to senior support
  createTicket(agent, {
    subject: "Production database connection failing",
    description:
      "Our production database has been refusing connections for the past 10 minutes. All our customers are unable to access the application. Error: Connection timeout after 30 seconds.",
    customerEmail: "cto@bigclient.com",
    customerName: "Sarah Johnson",
  });

  // Stagger tickets to simulate real arrivals
  // (Also gives agent time to process previous ticket)
  await delay(3000);

  // Scenario 2: HIGH - Enterprise feature request
  // Multiple users affected, defined deadline → high priority
  // Should be routed to product, alert sent to PM
  createTicket(agent, {
    subject: "Need SSO integration for enterprise rollout",
    description:
      "We need SAML SSO integration to complete our enterprise deployment. This is blocking our rollout to 500 users scheduled for next month.",
    customerEmail: "admin@enterprise.com",
    customerName: "Mike Chen",
  });

  await delay(3000);

  // Scenario 3: NORMAL - User question
  // Single user, how-to inquiry → normal priority
  // Routed to support, no escalation needed
  createTicket(agent, {
    subject: "How do I export data to CSV?",
    description:
      "I want to export my report data to CSV format but cannot find the option in the UI. Can you guide me through the steps?",
    customerEmail: "user@startup.com",
    customerName: "Jane Smith",
  });

  await delay(3000);

  // Scenario 4: HIGH - Billing issue
  // Financial impact, single customer, but urgent resolution needed
  // Routed to billing, flagged as high priority
  createTicket(agent, {
    subject: "Charged twice for monthly subscription",
    description:
      "I noticed two charges on my credit card this month for the same subscription. Can you investigate and refund the duplicate charge?",
    customerEmail: "accounts@company.com",
    customerName: "Robert Williams",
  });

  // Final delay ensures agent has time to start processing last ticket
  await delay(3000);
}

/**
 * Simple Async Delay Helper
 * ==========================
 *
 * Used to space out ticket arrivals in the demo.
 * Lets the agent process each ticket before the next one arrives.
 *
 * In production, you wouldn't need this - tickets arrive whenever they do.
 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Application Entrypoint
 * =======================
 *
 * Checks if this file is being run directly (not imported as a module)
 * If so, starts the main demo.
 *
 * This allows the file to be used as:
 * - Direct script: `bun run dev` or `tsx index.ts`
 * - Imported module: `import { createTicketTriageAgent } from './index.ts'`
 */
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(console.error);
}
