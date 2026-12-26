import type { MessageKey } from "./i18n";

/**
 * What an agent is doing, in plain words, from the name of the tool it uses. The names are the system's own
 * ("business_snapshot"): no screen shows one. A tool without words here fails a test (server/doing.test.ts).
 */
const DOING: Record<string, string> = {
  diary: "list_appointments list_stays check_stay_availability book_stay find_stay change_stay cancel_stay join_waitlist prepare_stay_message",
  money: "get_payment_balance list_open_balances payments_summary create_payment_request create_payment_link note_payment_claim customer_says_paid send_payment_reminder record_payment refund_payment credit_payment write_off_payment cancel_payment_request set_payment_dispute dismiss_payment_claim issue_receipt",
  numbers: "business_snapshot list_service_cases",
  chances: "money_chances",
  customers: "customers check_marketing_consent",
  picture: "make_ai_image edit_ai_image plan_ai_image plan_ai_edit process_image cut_out use_photo compose_layers read_layers revise_layers render_still derive_formats send_profile_picture",
  design: "brand_visual_language recall_design_knowledge propose_directions choose_direction choose_method design_toolbox visual_catalog record_design_learning ask_concept_team reject_concepts start_ad_job finish_ad_job",
  eye: "critique_design inspect_photo assess_photo view_piece studio_review",
  video: "make_video_ad make_word_video make_chat_video change_video_music animation_handoff",
  post: "make_instagram_carousel plan_production produce_piece revise_piece",
  pieces: "list_pieces open_piece approve_piece decide_piece export_piece picture_spend",
  site: "build_site_page change_site_page add_site_photos check_business_page publish_business_page rewrite_site_page connect_domain domain_status",
  message: "gmail_draft draft_customer_broadcast send_customer_broadcast send_to_my_whatsapp send_piece_to_my_whatsapp list_pending_messages decide_pending_message",
  mail: "gmail_search gmail_read",
  call: "call_for_me ask_owner wait_for_owner personal_detail do_not_call_again finish_call",
  reviews: "list_review_replies publish_review_reply skip_review_reply",
  note: "remember_preference forget_preference save_owner_needs save_owner_channels save_page_answer update_business_info",
  plan: "first_customers_plan first_customers_done",
  google: "google_kit",
  colleague: "ask_teammate",
  meeting: "meeting_link",
};
const OWN = new Set("check_availability book_appointment find_booking cancel_booking reschedule_booking handoff_to_human search_knowledge list_apps query_records create_record update_record send_message delegate_task web_search create_social_content write_blog_post".split(" "));
const KEY = new Map(Object.entries(DOING).flatMap(([what, tools]) => tools.split(" ").map((t) => [t, `doing.${what}`] as const)));

export const known = (tool: string) => OWN.has(tool) || KEY.has(tool);
/** The words for a tool; "at work" for one nobody named. */
export const doing = (tool: string) => (OWN.has(tool) ? `toolUse.${tool}` : (KEY.get(tool) ?? "doing.work")) as MessageKey;
