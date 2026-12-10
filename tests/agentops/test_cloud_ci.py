"""Guard the proposed dashboard PR workflow's trust boundary without dependencies."""
import re
import runpy
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
parse = runpy.run_path(str(ROOT / 'tests/test_availability_workflow.py'))['parse']


class AgentOpsCloudCITests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.text = (ROOT / '.github/workflows/agentops-ci.yml').read_text()
        cls.workflow = parse(cls.text)
        cls.job = cls.workflow['jobs']['verify']
        cls.steps = cls.job['steps']

    def test_only_pr_events_and_read_permission(self):
        self.assertEqual(set(self.workflow['on']), {'pull_request'})
        self.assertEqual(self.workflow['on']['pull_request']['types'],
                         ['opened', 'synchronize', 'reopened', 'ready_for_review'])
        self.assertEqual(self.workflow['permissions'], {'contents': 'read'})
        self.assertEqual(self.job['timeout-minutes'], 25)

    def test_pr_concurrency_does_not_collide_across_candidates(self):
        concurrency = self.workflow['concurrency']
        self.assertIn('github.event.pull_request.number', concurrency['group'])
        self.assertIs(concurrency['cancel-in-progress'], True)

    def test_immutable_actions_no_retained_checkout_credentials(self):
        uses = [step['uses'] for step in self.steps if 'uses' in step]
        self.assertEqual(len(uses), 2)
        for action in uses:
            self.assertRegex(action, r'^actions/[a-z-]+@[0-9a-f]{40}$')
        checkout = next(s for s in self.steps if s.get('uses', '').startswith('actions/checkout@'))
        self.assertIs(checkout['with']['persist-credentials'], False)

    def test_no_privileged_trigger_secret_or_publisher(self):
        self.assertNotIn('pull_request_target', self.text)
        self.assertNotIn('workflow_run', self.text)
        self.assertNotIn('secrets.', self.text)
        self.assertNotIn('deployment', self.text.lower())
        self.assertNotRegex(self.text, re.compile(r'permissions:\s*write-all'))
        self.assertEqual([s['run'] for s in self.steps if 'run' in s], ['python3 tests/agentops/test_cloud_ci.py -v', 'npm ci', 'npm run verify'])


if __name__ == '__main__':
    unittest.main()
