/**
 * Shared soldier roster names for server persistence, family accounts,
 * and sanitized status relays.
 */

export const SOLDIER_REAL_NAMES = [
  'Rohan Sharma',
  'Vikram Singh',
  'Arjun Nair',
  'Karan Patel',
  'Aditya Verma',
  'Rajesh Kumar',
  'Siddharth Rao',
  'Manish Thakur',
  'Deepak Joshi',
  'Nikhil Chauhan',
  'Suresh Yadav',
  'Pradeep Rana',
  'Harish Rawat',
  'Anil Deshmukh',
  'Vivek Kulkarni',
  'Gaurav Tiwari',
  'Amit Mishra',
  'Sanjay Rathore',
  'Rakesh Bisht',
  'Naveen Negi',
  'Tarun Gill',
  'Pankaj Dubey',
  'Mohit Pawar',
  'Kunal Mehta',
  'Ashok Reddy',
  'Sumit Bansal',
  'Dinesh Dogra',
  'Lalit Solanki',
  'Yashwant Patil',
  'Devendra Bhatt',
];

export function getSoldierRealName(nodeId, customName = null) {
  if (customName && String(customName).trim()) {
    return String(customName).trim();
  }
  const match = String(nodeId || '').match(/(\d+)/);
  if (match) {
    const idx = Math.max(0, Number(match[1]) - 1);
    return SOLDIER_REAL_NAMES[idx % SOLDIER_REAL_NAMES.length];
  }
  return 'Soldier';
}
