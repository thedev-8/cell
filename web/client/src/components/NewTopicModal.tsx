import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useHubStore } from '@/store/useHubStore';
import type { BlueprintInfo } from '@/types/hub';

interface NewTopicModalProps {
  open: boolean;
  workRoot: string;
  blueprints: BlueprintInfo[];
  onClose: () => void;
}

export function NewTopicModal({ open, workRoot, blueprints, onClose }: NewTopicModalProps) {
  const qc = useQueryClient();
  const openTopic = useHubStore((s) => s.openTopic);

  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: () => api.getProjects(),
    enabled: open,
  });

  const [title, setTitle] = useState('');
  const [projectPath, setProjectPath] = useState(workRoot);
  const [blueprint, setBlueprint] = useState(blueprints[0]?.name ?? 'agy');
  const [effort, setEffort] = useState('high');
  const [goalText, setGoalText] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const createMut = useMutation({
    mutationFn: () =>
      api.createTopic({
        title: title.trim(),
        projectPath: projectPath.trim() || workRoot,
        blueprint,
        effort,
        goalText: goalText.trim(),
      }),
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: ['topics'] });
      void qc.invalidateQueries({ queryKey: ['projects'] });
      setTitle('');
      setGoalText('');
      setErr(null);
      onClose();
      openTopic(created.id);
    },
    onError: (e: Error) => setErr(e.message),
  });

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-topic-heading"
    >
      <div className="w-full max-w-lg rounded border border-[#2F2B27] bg-[#1B1917] p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 id="new-topic-heading" className="text-[17px] font-semibold text-[#EDE8DF]">
            New Project Topic
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded text-[#A69D91] hover:bg-[#24211E] hover:text-[#EDE8DF]"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (title.trim()) createMut.mutate();
          }}
          className="space-y-3.5"
        >
          <label className="block text-[13px] text-[#A69D91]">
            <span>Project folder</span>
            <select
              value={projectPath}
              onChange={(e) => {
                const p = e.target.value;
                setProjectPath(p);
                const found = projectsQuery.data?.find((x) => x.path === p);
                if (found && !title.trim()) setTitle(found.name);
              }}
              className="mt-1 min-h-[40px] w-full rounded border border-[#2F2B27] bg-[#24211E] px-3 font-mono text-[13px] text-[#EDE8DF]"
            >
              <option value={workRoot}>{workRoot} (Workspace Root)</option>
              {(projectsQuery.data ?? []).map((p) => (
                <option key={p.path} value={p.path}>
                  {p.name} — {p.path}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-[13px] text-[#A69D91]">
            <span>Topic title</span>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Deploy tracker v2"
              className="mt-1 min-h-[40px] w-full rounded border border-[#2F2B27] bg-[#24211E] px-3 text-[14px] text-[#EDE8DF]"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-[13px] text-[#A69D91]">
              <span>Agent blueprint</span>
              <select
                value={blueprint}
                onChange={(e) => setBlueprint(e.target.value)}
                className="mt-1 min-h-[40px] w-full rounded border border-[#2F2B27] bg-[#24211E] px-3 font-mono text-[13px] text-[#EDE8DF]"
              >
                {blueprints.map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name} ({b.isLocal ? 'local $0' : b.runtime})
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-[13px] text-[#A69D91]">
              <span>Effort</span>
              <select
                value={effort}
                onChange={(e) => setEffort(e.target.value)}
                className="mt-1 min-h-[40px] w-full rounded border border-[#2F2B27] bg-[#24211E] px-3 font-mono text-[13px] text-[#EDE8DF]"
              >
                <option value="low">low</option>
                <option value="medium">medium</option>
                <option value="high">high</option>
                <option value="xhigh">xhigh</option>
              </select>
            </label>
          </div>

          <label className="block text-[13px] text-[#A69D91]">
            <span>Goal (optional)</span>
            <textarea
              rows={3}
              value={goalText}
              onChange={(e) => setGoalText(e.target.value)}
              placeholder="What does finished look like for this workstream?"
              className="mt-1 w-full rounded border border-[#2F2B27] bg-[#24211E] px-3 py-2 text-[13.5px] text-[#EDE8DF]"
            />
          </label>

          {err && <p className="text-[13px] text-[#DF5B4E]">{err}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded border border-[#2F2B27] px-4 text-[13.5px] text-[#A69D91] hover:text-[#EDE8DF]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!title.trim() || createMut.isPending}
              className="min-h-[40px] rounded bg-[#E8751A] px-4 text-[13.5px] font-semibold text-[#121110] hover:bg-[#D46611] disabled:opacity-45"
            >
              Create topic
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
