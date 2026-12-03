/**
 * Ready-made ways to earn coins and AI credits that admins pick from when adding a reward rule.
 * `live` marks activities the app already reports (via award_coins); any other preset is saved
 * and switched on, but only pays out once the app starts reporting that activity.
 */
export interface RewardPreset {
  key: string;
  label: string;
  description: string;
  category: string;
  coins: number;
  credits: number;
  perDayLimit: number | null;
  live?: boolean;
}

export const LIVE_REWARD_KEYS = [
  'daily_login', 'first_submission_daily', 'problem_solved_easy', 'problem_solved_medium', 'problem_solved_hard',
] as const;

const p = (category: string, key: string, label: string, description: string, coins: number, credits: number, perDayLimit: number | null = 1): RewardPreset => ({
  key, label, description, category, coins, credits, perDayLimit,
  live: (LIVE_REWARD_KEYS as readonly string[]).includes(key),
});

export const REWARD_PRESETS: RewardPreset[] = [
  // Daily habits
  p('Daily habits', 'daily_login', 'Daily Login', 'Open JavaLabs on a new day.', 100, 2),
  p('Daily habits', 'first_submission_daily', 'First Submission of the Day', 'Submit any solution for the first time today.', 20, 1),
  p('Daily habits', 'daily_question_solved', 'Daily Question Solved', "Solve today's daily question.", 15, 2),
  p('Daily habits', 'daily_goal_met', 'Daily Goal Met', 'Reach the daily practice goal.', 25, 2),
  p('Daily habits', 'study_session_30', '30-Minute Study Session', 'Practise for 30 minutes in one day.', 20, 1),
  p('Daily habits', 'pomodoro_completed', 'Pomodoro Completed', 'Finish a focus timer session.', 10, 0.5, 4),
  p('Daily habits', 'today_review_done', "Today's Review Finished", 'Complete the Today review list.', 15, 1),
  // Problem solving
  p('Problem solving', 'problem_solved_easy', 'Easy Problem Solved', 'Pass every test on an easy problem.', 10, 0.5, null),
  p('Problem solving', 'problem_solved_medium', 'Medium Problem Solved', 'Pass every test on a medium problem.', 20, 1, null),
  p('Problem solving', 'problem_solved_hard', 'Hard Problem Solved', 'Pass every test on a hard problem.', 35, 2, null),
  p('Problem solving', 'perfect_score', 'Perfect Score', 'Solve a problem on the first submission.', 25, 1, null),
  p('Problem solving', 'all_approaches_solved', 'All Three Approaches', 'Solve brute, better and optimal for one problem.', 40, 3, null),
  p('Problem solving', 'optimal_complexity', 'Optimal Complexity Reached', 'Complexity analysis confirms an optimal solution.', 20, 1, 5),
  p('Problem solving', 'custom_tests_passed', 'Own Test Cases Passed', 'Add your own test case and pass it.', 5, 0.5, 5),
  p('Problem solving', 'problems_solved_10', '10 Problems Solved', 'Reach 10 solved problems in total.', 100, 10, null),
  p('Problem solving', 'problems_solved_50', '50 Problems Solved', 'Reach 50 solved problems in total.', 300, 25, null),
  p('Problem solving', 'problems_solved_100', '100 Problems Solved', 'Reach 100 solved problems in total.', 600, 50, null),
  p('Problem solving', 'quick_practice_done', 'Quick Practice Finished', 'Finish a quick practice round.', 10, 0.5, 3),
  p('Problem solving', 'generated_problem_solved', 'Generated Problem Solved', 'Solve a problem from the problem generator.', 15, 1, 3),
  // Roadmaps & topics
  p('Roadmaps & topics', 'topic_completed', 'Topic Completed', 'Finish every problem in a roadmap topic.', 80, 5, null),
  p('Roadmaps & topics', 'striver_sheet_progress_25', 'Striver Sheet 25%', 'Complete a quarter of the Striver sheet.', 150, 10, null),
  p('Roadmaps & topics', 'neetcode_progress_25', 'NeetCode 25%', 'Complete a quarter of the NeetCode roadmap.', 150, 10, null),
  p('Roadmaps & topics', 'leetcode150_progress_25', 'Top 150 at 25%', 'Complete a quarter of the LeetCode Top 150.', 150, 10, null),
  p('Roadmaps & topics', 'weak_topic_improved', 'Weak Topic Improved', 'Solve a problem in a topic marked as weak.', 20, 1, 3),
  p('Roadmaps & topics', 'adaptive_path_step', 'Learning Path Step', 'Finish a step of your adaptive learning path.', 15, 1, 3),
  // Streaks & goals
  p('Streaks & goals', 'streak_milestone_3', '3-Day Streak', 'Practise three days in a row.', 15, 1),
  p('Streaks & goals', 'streak_milestone_7', '7-Day Streak Milestone', 'Practise seven days in a row.', 30, 3),
  p('Streaks & goals', 'streak_milestone_30', '30-Day Streak', 'Practise thirty days in a row.', 200, 15),
  p('Streaks & goals', 'streak_milestone_100', '100-Day Streak', 'Practise one hundred days in a row.', 750, 50),
  p('Streaks & goals', 'weekly_goal_met', 'Weekly Goal Met', 'Reach your weekly goal.', 40, 3),
  p('Streaks & goals', 'study_plan_week_done', 'Study Plan Week Done', 'Finish every task in a study-plan week.', 50, 4),
  // Learning
  p('Learning', 'flashcard_review_7', 'Flashcard Review Streak', 'Review flashcards seven days in a row.', 20, 1),
  p('Learning', 'flashcards_reviewed_20', '20 Flashcards Reviewed', 'Review twenty flashcards in a day.', 10, 0.5),
  p('Learning', 'spaced_repetition_done', 'Spaced Repetition Done', 'Clear all cards due today.', 15, 1),
  p('Learning', 'pattern_learned', 'Pattern Learned', 'Read a pattern in the patterns library.', 5, 0.5, 3),
  p('Learning', 'cheat_sheet_read', 'Cheat Sheet Read', 'Open and read a cheat sheet.', 5, 0, 2),
  p('Learning', 'learning_mode_lesson', 'Lesson Finished', 'Finish a lesson in learning mode.', 15, 1, 3),
  p('Learning', 'visualizer_used', 'Code Visualized', 'Step through code in the visualizer.', 5, 0.5, 3),
  p('Learning', 'notes_saved', 'Notes Saved', 'Save notes on a problem.', 5, 0, 5),
  p('Learning', 'interview_simulation_done', 'Mock Interview Finished', 'Complete an interview simulation.', 50, 3),
  // Community
  p('Community', 'discussion_post_created', 'Raised a Discussion', 'Start a discussion thread.', 20, 1, 3),
  p('Community', 'helpful_reply', 'Helpful Discussion Reply', 'Reply that others mark as helpful.', 15, 1, 5),
  p('Community', 'solution_shared', 'Solution Shared', 'Share a solution with the community.', 15, 1, null),
  p('Community', 'solution_upvoted', 'Solution Upvoted', 'Another learner upvotes your solution.', 5, 0.5, 10),
  p('Community', 'code_review_given', 'Code Review Given', 'Review another learner’s code.', 20, 1, 3),
  p('Community', 'issue_reported', 'Issue Reported', 'Report a bug that staff confirm.', 30, 3, null),
  p('Community', 'friend_invited', 'Friend Invited', 'A friend joins with your invite.', 100, 10, null),
  p('Community', 'custom_problem_created', 'Problem Created', 'Publish a custom problem for others.', 40, 3, 2),
  // Contests
  p('Contests', 'contest_participation', 'Contest Participation', 'Take part in a contest.', 25, 2),
  p('Contests', 'contest_top_10', 'Contest Top 10', 'Finish a contest in the top ten.', 150, 10, null),
  p('Contests', 'contest_winner', 'Contest Winner', 'Win a contest.', 400, 25, null),
  p('Contests', 'leaderboard_top_100', 'Leaderboard Top 100', 'Enter the global top 100.', 100, 5, null),
  p('Contests', 'lobby_match_won', 'Lobby Match Won', 'Win a head-to-head lobby match.', 30, 2, 5),
  // Profile & account
  p('Profile & account', 'profile_completed', 'Profile Completed', 'Fill in every profile field.', 50, 5, null),
  p('Profile & account', 'github_connected', 'GitHub Connected', 'Connect GitHub to sync solutions.', 50, 5, null),
  p('Profile & account', 'email_verified', 'Email Verified', 'Confirm your email address.', 25, 5, null),
  p('Profile & account', 'achievement_unlocked', 'Achievement Unlocked', 'Unlock any achievement.', 20, 1, 5),
  p('Profile & account', 'progress_exported', 'Progress Exported', 'Export your progress report.', 10, 0, null),
  p('Profile & account', 'account_anniversary', 'Account Anniversary', 'One year with JavaLabs.', 500, 50, null),
  // Special
  p('Special', 'beta_tester', 'Beta Tester Bonus', 'Thanks for testing new features early.', 200, 20, null),
  p('Special', 'feedback_survey', 'Feedback Survey', 'Answer a feedback survey.', 30, 3, null),
  p('Special', 'holiday_bonus', 'Holiday Bonus', 'Seasonal gift for active learners.', 100, 10, null),
  p('Special', 'comeback_bonus', 'Welcome Back Bonus', 'Return after 14 days away.', 50, 5, null),
];

export const REWARD_PRESET_CATEGORIES = Array.from(new Set(REWARD_PRESETS.map((r) => r.category)));

/** Turns any label into a rule key: lowercase words joined by underscores. */
export function toRuleKey(text: string): string {
  return text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
}
