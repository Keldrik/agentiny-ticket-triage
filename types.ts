/**
 * Type Definitions for Ticket Triage System
 * ==========================================
 *
 * Core data types and state structure for autonomous ticket management.
 * Everything flows through these types throughout the workflow.
 */

/**
 * Priority Levels
 * ================
 *
 * Determines urgency of response and escalation rules.
 *
 * - urgent: System down, data loss, security → immediate response
 * - high: Major impact, multiple users, deadlines → same-day response
 * - normal: Standard issues, single users, feature requests → 1-2 days
 * - low: General questions, nice-to-have features → 3+ days
 *
 * Customize these for your organization's SLA definitions.
 */
export type Priority = "urgent" | "high" | "normal" | "low";

/**
 * Ticket Categories
 * ==================
 *
 * Classifies the type of issue. Used for routing to appropriate departments.
 *
 * - bug: Something broken, crash, error, unexpected behavior
 * - feature: New functionality request, enhancement, improvement
 * - question: How-to, documentation, usage, best practices
 * - billing: Payment, invoicing, subscription, refund issues
 * - other: Miscellaneous or uncategorizable issues
 *
 * Customize to match your business (e.g., add 'partner', 'sales', 'security')
 */
export type Category = "bug" | "feature" | "question" | "billing" | "other";

/**
 * Departments/Teams
 * ===================
 *
 * The team responsible for handling a ticket.
 * Maps to DEPARTMENT_ROUTING in index.ts.
 *
 * - engineering: Development team (bugs, technical issues)
 * - product: Product management (features, roadmap)
 * - support: Customer support (questions, how-to)
 * - billing: Finance/accounting team (payments, invoices)
 *
 * Customize to match your organization structure.
 */
export type Department = "engineering" | "product" | "support" | "billing";

/**
 * Ticket Status / Workflow Stage
 * ===============================
 *
 * Represents where a ticket is in its lifecycle.
 * Each status change triggers different agent actions.
 *
 * - new: Just arrived, waiting for AI classification
 * - classified: AI assigned priority + category, waiting for routing
 * - routed: Assigned to department, waiting for assignment/escalation
 * - assigned: Assigned to person (for urgent tickets)
 *
 * Workflow progression: new → classified → routed → assigned (if urgent)
 *
 * You can extend this (e.g., 'in-progress', 'resolved', 'closed')
 */
export type Status = "new" | "classified" | "routed" | "assigned";

/**
 * Support Ticket Structure
 * ========================
 *
 * Represents a single customer support ticket flowing through the system.
 *
 * **Customer-provided fields (required at creation):**
 * - subject: Brief title of the issue
 * - description: Detailed problem description
 * - customerName: Person reporting the issue
 * - customerEmail: Email to reply to
 *
 * **System-generated fields:**
 * - id: Unique ticket ID (auto-generated, e.g., TKT-1, TKT-42)
 * - createdAt: When ticket was received
 * - status: Current workflow stage
 *
 * **AI-classified fields (optional, populated by Claude):**
 * - priority: Urgency level determined by AI
 * - category: Issue type determined by AI
 *
 * **Routing and assignment fields:**
 * - department: Which team handles this ticket
 * - assignedTo: Email of person responsible (for escalations)
 *
 * **In production, consider adding:**
 * - tags: Custom tags for filtering/analytics
 * - customFields: Business-specific metadata
 * - notes: Internal team notes
 * - resolution: How it was resolved
 * - resolutionTime: Time to resolution
 * - customerTier: VIP, enterprise, standard
 * - productVersion: Which version the issue is in
 */
export interface Ticket {
  // Unique identifier (TKT-1, TKT-2, etc.)
  id: string;

  // Brief subject line of the issue
  subject: string;

  // Detailed description from customer
  description: string;

  // Contact information
  customerEmail: string;
  customerName: string;

  // When the ticket was created
  createdAt: Date;

  // AI-determined fields (optional until classified)
  priority?: Priority;
  category?: Category;

  // Routing/assignment
  department?: Department;
  assignedTo?: string;

  // Current workflow stage
  status: Status;
}

/**
 * Agent State / Application State
 * ================================
 *
 * The complete state of the ticket triage system.
 * This is what the Agentiny Agent monitors and acts upon.
 *
 * The Agent continuously watches state changes and fires triggers
 * whenever conditions become true. All workflow logic is driven by
 * state changes, making this the "source of truth" for the system.
 *
 * **Example state progression:**
 * 1. New ticket added to tickets array (status="new")
 * 2. Agent detects status="new", runs classification action
 * 3. Classification sets priority/category, changes status to "classified"
 * 4. Agent detects status="classified", runs routing action
 * 5. Routing sets department, changes status to "routed"
 * 6. Agent detects priority="urgent", runs auto-assignment
 * 7. Assignment sets assignedTo, changes status to "assigned"
 */
export interface TicketState {
  // All tickets in the system (past and present)
  // The agent iterates through this looking for tickets at each stage
  tickets: Ticket[];

  // Counter for generating unique ticket IDs
  // Incremented each time a ticket is created
  // Used to generate sequential IDs: TKT-1, TKT-2, TKT-3, etc.
  lastTicketId: number;
}

/**
 * AI Classification Response
 * ===========================
 *
 * The structured response returned by Claude when analyzing a ticket.
 *
 * We ask Claude to return exactly this JSON format so we can reliably
 * parse the response and extract the classifications.
 *
 * **Example Claude response:**
 * ```json
 * {
 *   "priority": "urgent",
 *   "category": "bug",
 *   "reasoning": "Production database completely down, all users blocked"
 * }
 * ```
 *
 * This is parsed and merged into the Ticket object for workflow routing.
 */
export interface TicketClassification {
  // The priority Claude determined (urgent, high, normal, or low)
  priority: Priority;

  // The category Claude determined (bug, feature, question, billing, other)
  category: Category;

  // Brief explanation of the classification (for logging/auditing)
  // Helps understand why Claude made this decision
  reasoning: string;
}
