import type { Question } from '../types'

/** Seed questions used until Supabase is wired up, grouped into sections. */
export const seedQuestions: Question[] = [
  // ---------- Mathematics ----------
  {
    id: 'q1',
    section: 'Mathematics',
    question: 'What is 2 + 2 * 2?',
    options: ['8', '6', '4', '2'],
    correct_index: 1,
    created_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'q2',
    section: 'Mathematics',
    question: 'What is the square root of 144?',
    options: ['10', '11', '12', '14'],
    correct_index: 2,
    created_at: '2026-01-01T00:00:01Z',
  },
  {
    id: 'q3',
    section: 'Mathematics',
    question: 'What is 15% of 200?',
    options: ['20', '25', '30', '35'],
    correct_index: 2,
    created_at: '2026-01-01T00:00:02Z',
  },
  // ---------- Science ----------
  {
    id: 'q4',
    section: 'Science',
    question: 'Which planet is known as the Red Planet?',
    options: ['Venus', 'Mars', 'Jupiter', 'Saturn'],
    correct_index: 1,
    created_at: '2026-01-01T00:00:03Z',
  },
  {
    id: 'q5',
    section: 'Science',
    question: 'Which gas do plants absorb from the atmosphere?',
    options: ['Oxygen', 'Nitrogen', 'Carbon dioxide', 'Hydrogen'],
    correct_index: 2,
    created_at: '2026-01-01T00:00:04Z',
  },
  {
    id: 'q6',
    section: 'Science',
    question: 'What is the chemical formula of water?',
    options: ['CO2', 'H2O', 'O2', 'NaCl'],
    correct_index: 1,
    created_at: '2026-01-01T00:00:05Z',
  },
  // ---------- Social ----------
  {
    id: 'q7',
    section: 'Social',
    question: 'Which is the largest continent by area?',
    options: ['Africa', 'Europe', 'Asia', 'North America'],
    correct_index: 2,
    created_at: '2026-01-01T00:00:06Z',
  },
  {
    id: 'q8',
    section: 'Social',
    question: 'The Great Wall is located in which country?',
    options: ['Japan', 'India', 'Mongolia', 'China'],
    correct_index: 3,
    created_at: '2026-01-01T00:00:07Z',
  },
  {
    id: 'q9',
    section: 'Social',
    question: 'Who was the first Prime Minister of India?',
    options: ['Mahatma Gandhi', 'Jawaharlal Nehru', 'Sardar Patel', 'Dr. Rajendra Prasad'],
    correct_index: 1,
    created_at: '2026-01-01T00:00:08Z',
  },
]
