/** A read-only label. The surrounding card and its status keep their own colours. */
export function SubjectBadge({ subject }: { subject?: string | null }) {
  const name = subject?.trim();
  return name ? <span className="subject-badge" data-subject={name}>{name}</span> : null;
}

export function SubjectBadges({ subjects }: { subjects: readonly string[] }) {
  return subjects.map(subject => <SubjectBadge key={subject} subject={subject} />);
}
